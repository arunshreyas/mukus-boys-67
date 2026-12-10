import crypto from "node:crypto";
import type { CandidateEligibilityStatus } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { verifyExamCommitment } from "@/services/commitments/assignment-commitment";

export class RosterError extends Error {
  readonly status: 403 | 404 | 409 | 422;
  readonly code: string;

  constructor(
    status: 403 | 404 | 409 | 422,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface CandidateRosterInputRow {
  rollNumber: string;
  fullName: string;
  centreCode: string;
  seatNumber?: number;
  eligibilityStatus?: CandidateEligibilityStatus;
}

export function generateCandidateResultLookupCode(): string {
  return crypto.randomBytes(16).toString("hex").toUpperCase();
}

export function hashCandidateLookupCode(rollNumber: string, code: string): string {
  return crypto
    .createHash("sha256")
    .update(`${rollNumber.trim().toUpperCase()}:${code.trim().toUpperCase()}`, "utf8")
    .digest("hex");
}

export function parseCandidateRosterCsv(csvText: string): {
  rows: CandidateRosterInputRow[];
  parseErrors: Array<{ line: number; message: string }>;
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return {
      rows: [],
      parseErrors: [{ line: 1, message: "CSV must include header row and at least one candidate row" }],
    };
  }

  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const rollIdx = headers.indexOf("rollnumber");
  const nameIdx = headers.indexOf("fullname");
  const centreIdx = headers.indexOf("centrecode");
  const seatIdx = headers.indexOf("seatnumber");
  const eligIdx = headers.indexOf("eligibilitystatus");

  if (rollIdx === -1 || nameIdx === -1 || centreIdx === -1) {
    return {
      rows: [],
      parseErrors: [
        {
          line: 1,
          message: "CSV header must contain rollNumber,fullName,centreCode (optional: seatNumber,eligibilityStatus)",
        },
      ],
    };
  }

  const rows: CandidateRosterInputRow[] = [];
  const parseErrors: Array<{ line: number; message: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const rollNumber = cols[rollIdx] ?? "";
    const fullName = cols[nameIdx] ?? "";
    const centreCode = cols[centreIdx] ?? "";
    if (!rollNumber || !fullName || !centreCode) {
      parseErrors.push({ line: i + 1, message: "Missing required rollNumber, fullName, or centreCode" });
      continue;
    }

    let seatNumber: number | undefined;
    if (seatIdx !== -1 && cols[seatIdx]) {
      const parsedSeat = Number(cols[seatIdx]);
      if (!Number.isInteger(parsedSeat) || parsedSeat < 1 || parsedSeat > 50) {
        parseErrors.push({ line: i + 1, message: `Invalid seatNumber "${cols[seatIdx]}" (must be 1..50)` });
        continue;
      }
      seatNumber = parsedSeat;
    }

    let eligibilityStatus: CandidateEligibilityStatus = "ELIGIBLE";
    if (eligIdx !== -1 && cols[eligIdx]) {
      const val = cols[eligIdx].toUpperCase();
      if (val !== "ELIGIBLE" && val !== "INELIGIBLE" && val !== "WITHHELD") {
        parseErrors.push({ line: i + 1, message: `Invalid eligibilityStatus "${cols[eligIdx]}"` });
        continue;
      }
      eligibilityStatus = val;
    }

    rows.push({
      rollNumber: rollNumber.toUpperCase(),
      fullName,
      centreCode: centreCode.toUpperCase(),
      seatNumber,
      eligibilityStatus,
    });
  }

  return { rows, parseErrors };
}

/**
 * Validates and persists a candidate roster for an examination.
 * Strictly enforces <= 50 seats per centre, unique rollNumbers, and unique workstation bindings.
 */
export async function importCandidateRoster(params: {
  examId: string;
  rows: CandidateRosterInputRow[];
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
    select: { id: true, seatsPerCentre: true, status: true },
  });
  if (!exam) {
    throw new RosterError(404, "EXAM_NOT_FOUND", "Examination not found");
  }
  if (exam.status === "CLOSED" || exam.status === "CANCELLED") {
    throw new RosterError(409, "EXAM_NOT_OPEN", `Cannot import roster for ${exam.status} exam`);
  }

  const assignedCentres = await prisma.examCentre.findMany({
    where: { examId: exam.id },
    select: {
      centreId: true,
      centre: { select: { id: true, code: true, seatCount: true } },
    },
  });
  const centreByCode = new Map(assignedCentres.map((ec) => [ec.centre.code.toUpperCase(), ec.centre]));

  const [existingCandidates, existingWorkstations, papers] = await Promise.all([
    prisma.examCandidate.findMany({
      where: { examId: exam.id },
      select: { rollNumber: true, centreId: true, seatNumber: true },
    }),
    prisma.workstation.findMany({
      where: { registrationStatus: "REGISTERED" },
      select: { id: true, centreId: true, seatNumber: true },
    }),
    prisma.paper.findMany({
      where: { examId: exam.id },
      select: { id: true, centreId: true },
    }),
  ]);

  const existingRollSet = new Set(existingCandidates.map((c) => c.rollNumber.toUpperCase()));
  const usedSeatsByCentre = new Map<string, Set<number>>();
  for (const c of existingCandidates) {
    if (c.seatNumber == null) continue;
    const set = usedSeatsByCentre.get(c.centreId) ?? new Set<number>();
    set.add(c.seatNumber);
    usedSeatsByCentre.set(c.centreId, set);
  }

  const wsByCentreSeat = new Map<string, string>();
  for (const ws of existingWorkstations) {
    wsByCentreSeat.set(`${ws.centreId}:${ws.seatNumber}`, ws.id);
  }
  const paperByCentre = new Map(papers.map((p) => [p.centreId, p.id]));

  const createdRecords: Array<{
    rollNumber: string;
    fullName: string;
    centreCode: string;
    seatNumber: number;
    resultLookupCode: string;
  }> = [];
  const toInsert: Array<{
    examId: string;
    rollNumber: string;
    fullName: string;
    centreId: string;
    workstationId: string;
    seatNumber: number;
    paperId: string | null;
    eligibilityStatus: CandidateEligibilityStatus;
    resultLookupCodeHash: string;
  }> = [];
  const rowErrors: Array<{ rollNumber: string; message: string }> = [];

  for (const row of params.rows) {
    const roll = row.rollNumber.trim().toUpperCase();
    const centre = centreByCode.get(row.centreCode.trim().toUpperCase());
    if (!centre) {
      rowErrors.push({ rollNumber: roll, message: `Centre ${row.centreCode} is not assigned to this exam` });
      continue;
    }
    if (existingRollSet.has(roll)) {
      rowErrors.push({ rollNumber: roll, message: `Duplicate rollNumber ${roll} in this exam` });
      continue;
    }

    const maxSeats = Math.min(exam.seatsPerCentre, centre.seatCount, 50);
    const usedSeats = usedSeatsByCentre.get(centre.id) ?? new Set<number>();
    let targetSeat = row.seatNumber;
    if (targetSeat === undefined) {
      for (let s = 1; s <= maxSeats; s++) {
        if (!usedSeats.has(s)) {
          targetSeat = s;
          break;
        }
      }
    }

    if (targetSeat === undefined || targetSeat < 1 || targetSeat > maxSeats) {
      rowErrors.push({
        rollNumber: roll,
        message: `Centre ${centre.code} has reached its maximum seat capacity (${maxSeats})`,
      });
      continue;
    }
    if (usedSeats.has(targetSeat)) {
      rowErrors.push({
        rollNumber: roll,
        message: `Seat ${targetSeat} at ${centre.code} is already assigned`,
      });
      continue;
    }

    const workstationId = wsByCentreSeat.get(`${centre.id}:${targetSeat}`);
    if (!workstationId) {
      rowErrors.push({
        rollNumber: roll,
        message: `No registered workstation found for ${centre.code} seat ${targetSeat}`,
      });
      continue;
    }

    const lookupCode = generateCandidateResultLookupCode();
    existingRollSet.add(roll);
    usedSeats.add(targetSeat);
    usedSeatsByCentre.set(centre.id, usedSeats);

    toInsert.push({
      examId: exam.id,
      rollNumber: roll,
      fullName: row.fullName.trim(),
      centreId: centre.id,
      workstationId,
      seatNumber: targetSeat,
      paperId: paperByCentre.get(centre.id) ?? null,
      eligibilityStatus: row.eligibilityStatus ?? "ELIGIBLE",
      resultLookupCodeHash: hashCandidateLookupCode(roll, lookupCode),
    });

    createdRecords.push({
      rollNumber: roll,
      fullName: row.fullName.trim(),
      centreCode: centre.code,
      seatNumber: targetSeat,
      resultLookupCode: lookupCode,
    });
  }

  for (let i = 0; i < toInsert.length; i += 500) {
    await prisma.examCandidate.createMany({
      data: toInsert.slice(i, i + 500),
      skipDuplicates: true,
    });
  }

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    action: "IMPORT_CANDIDATE_ROSTER",
    resourceType: "Exam",
    resourceId: exam.id,
    outcome: rowErrors.length > 0 && toInsert.length === 0 ? "DENIED" : "ALLOWED",
    metadata: {
      importedCount: toInsert.length,
      rejectedCount: rowErrors.length,
    },
  });

  return {
    examId: exam.id,
    importedCount: toInsert.length,
    rejectedCount: rowErrors.length,
    errors: rowErrors,
    issuedCredentials: createdRecords,
  };
}

/**
 * Attaches generated centre Papers to all ExamCandidates lacking paperId.
 */
export async function syncRosterPapersForExam(examId: string) {
  const papers = await prisma.paper.findMany({
    where: { examId },
    select: { id: true, centreId: true },
  });
  const byCentre = new Map(papers.map((p) => [p.centreId, p.id]));
  const candidates = await prisma.examCandidate.findMany({
    where: { examId, paperId: null },
    select: { id: true, centreId: true },
  });
  let updated = 0;
  for (const cand of candidates) {
    const paperId = byCentre.get(cand.centreId);
    if (!paperId) continue;
    await prisma.examCandidate.update({
      where: { id: cand.id },
      data: { paperId },
    });
    updated++;
  }
  return { examId, syncedCandidates: updated };
}

export async function listCentreRoster(examId: string, centreId: string) {
  return prisma.examCandidate.findMany({
    where: { examId, centreId },
    orderBy: [{ seatNumber: "asc" }, { rollNumber: "asc" }],
    select: {
      id: true,
      rollNumber: true,
      fullName: true,
      seatNumber: true,
      workstationId: true,
      paperId: true,
      eligibilityStatus: true,
      attendanceStatus: true,
      operatorConfirmedAt: true,
      verifiedAt: true,
      workstation: {
        select: { id: true, code: true, seatNumber: true, operationalStatus: true },
      },
      attempt: {
        select: {
          id: true,
          attemptStatus: true,
          startedAt: true,
          submittedAt: true,
          syncStatus: true,
        },
      },
      result: {
        select: {
          id: true,
          score: true,
          maxScore: true,
          publicationStatus: true,
        },
      },
    },
  });
}

export async function confirmCentreCandidateIdentity(params: {
  examId: string;
  centreId: string;
  candidateId: string;
  attendanceStatus: "PRESENT" | "ABSENT";
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const candidate = await prisma.examCandidate.findUnique({
    where: { id: params.candidateId },
    select: {
      id: true,
      examId: true,
      centreId: true,
      workstationId: true,
      rollNumber: true,
    },
  });
  if (!candidate || candidate.examId !== params.examId || candidate.centreId !== params.centreId) {
    throw new RosterError(404, "CANDIDATE_NOT_FOUND", "Candidate not found at this centre");
  }

  const now = new Date();
  const updated = await prisma.examCandidate.update({
    where: { id: candidate.id },
    data: {
      attendanceStatus: params.attendanceStatus,
      operatorConfirmedAt: params.attendanceStatus === "PRESENT" ? now : null,
      operatorConfirmedBy: params.attendanceStatus === "PRESENT" ? params.actorId : null,
    },
  });

  if (candidate.workstationId && params.attendanceStatus === "PRESENT") {
    await prisma.workstation.update({
      where: { id: candidate.workstationId },
      data: {
        operationalStatus: "CANDIDATE_VERIFIED",
        currentExamId: params.examId,
      },
    });
  }

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: "CENTRE_OPERATOR",
    action: "CENTRE_CANDIDATE_ATTENDANCE_CONFIRMED",
    resourceType: "ExamCandidate",
    resourceId: candidate.id,
    outcome: "ALLOWED",
    metadata: {
      examId: params.examId,
      centreId: params.centreId,
      rollNumber: candidate.rollNumber,
      attendanceStatus: params.attendanceStatus,
    },
  });

  return updated;
}

export async function reassignCandidateSeat(params: {
  examId: string;
  centreId: string;
  candidateId: string;
  targetSeatNumber: number;
  actorId: string;
  reason?: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const [candidate, targetWs, occupant] = await Promise.all([
    prisma.examCandidate.findUnique({
      where: { id: params.candidateId },
      include: { attempt: { select: { id: true, attemptStatus: true } } },
    }),
    prisma.workstation.findUnique({
      where: {
        centreId_seatNumber: {
          centreId: params.centreId,
          seatNumber: params.targetSeatNumber,
        },
      },
    }),
    prisma.examCandidate.findFirst({
      where: {
        examId: params.examId,
        centreId: params.centreId,
        seatNumber: params.targetSeatNumber,
      },
    }),
  ]);

  if (!candidate || candidate.examId !== params.examId || candidate.centreId !== params.centreId) {
    throw new RosterError(404, "CANDIDATE_NOT_FOUND", "Candidate not found at this centre");
  }
  if (!targetWs || targetWs.registrationStatus !== "REGISTERED") {
    throw new RosterError(
      404,
      "TARGET_WORKSTATION_UNAVAILABLE",
      `Registered workstation for seat ${params.targetSeatNumber} unavailable`
    );
  }
  if (occupant && occupant.id !== candidate.id) {
    throw new RosterError(
      409,
      "SEAT_OCCUPIED",
      `Seat ${params.targetSeatNumber} is already assigned to ${occupant.rollNumber}`
    );
  }
  if (candidate.attempt && candidate.attempt.attemptStatus !== "NOT_STARTED") {
    throw new RosterError(
      409,
      "ATTEMPT_IN_PROGRESS_OR_FINAL",
      "Cannot reassign seat after examination attempt has started"
    );
  }

  const prevSeat = candidate.seatNumber;
  const prevWsId = candidate.workstationId;

  const updated = await prisma.$transaction(async (tx) => {
    if (prevWsId && prevWsId !== targetWs.id) {
      await tx.workstation.update({
        where: { id: prevWsId },
        data: { operationalStatus: "AWAITING_CANDIDATE" },
      });
    }
    await tx.workstation.update({
      where: { id: targetWs.id },
      data: {
        operationalStatus: candidate.operatorConfirmedAt
          ? "CANDIDATE_VERIFIED"
          : "AWAITING_CANDIDATE",
        currentExamId: params.examId,
      },
    });
    return tx.examCandidate.update({
      where: { id: candidate.id },
      data: {
        seatNumber: params.targetSeatNumber,
        workstationId: targetWs.id,
      },
    });
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: "CENTRE_OPERATOR",
    action: "CANDIDATE_WORKSTATION_REASSIGNED",
    resourceType: "ExamCandidate",
    resourceId: candidate.id,
    outcome: "ALLOWED",
    metadata: {
      examId: params.examId,
      centreId: params.centreId,
      rollNumber: candidate.rollNumber,
      previousSeat: prevSeat,
      newSeat: params.targetSeatNumber,
      newWorkstationCode: targetWs.code,
      reason: params.reason ?? "Operator reassignment",
    },
  });

  return updated;
}

/**
 * Exports a strictly centre-scoped pre-distribution bundle containing ONLY:
 *  - Exam public timing & schedule config
 *  - Commitment public verification manifest (never other centres' assignments!)
 *  - EncryptedPaperPackage for this single centre (never answer keys or trustee shares!)
 *  - Scoped 50-workstation device hashes & scoped 50-seat candidate roster for THIS centre only
 */
export async function exportCentreScopedPreDistributionBundle(params: {
  examId: string;
  centreId: string;
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const [exam, centre, pkg, workstations, candidates, commitmentCheck] = await Promise.all([
    prisma.exam.findUnique({
      where: { id: params.examId },
      select: {
        id: true,
        name: true,
        description: true,
        releaseTime: true,
        startTime: true,
        endTime: true,
        durationMinutes: true,
        questionCount: true,
        status: true,
      },
    }),
    prisma.centre.findUnique({
      where: { id: params.centreId },
      select: { id: true, code: true, name: true, registeredLocation: true, keyVersion: true },
    }),
    prisma.encryptedPaperPackage.findFirst({
      where: { examId: params.examId, centreId: params.centreId },
      orderBy: { packageVersion: "desc" },
    }),
    prisma.workstation.findMany({
      where: { centreId: params.centreId, registrationStatus: "REGISTERED" },
      orderBy: { seatNumber: "asc" },
      select: {
        id: true,
        code: true,
        seatNumber: true,
        credentialHash: true,
        credentialKeyId: true,
        credentialVersion: true,
        registrationStatus: true,
      },
    }),
    prisma.examCandidate.findMany({
      where: { examId: params.examId, centreId: params.centreId },
      orderBy: { seatNumber: "asc" },
      select: {
        id: true,
        rollNumber: true,
        fullName: true,
        seatNumber: true,
        workstationId: true,
        paperId: true,
        eligibilityStatus: true,
        attendanceStatus: true,
        operatorConfirmedAt: true,
      },
    }),
    verifyExamCommitment(params.examId),
  ]);

  if (!exam || !centre) {
    throw new RosterError(404, "EXAM_OR_CENTRE_NOT_FOUND", "Examination or centre not found");
  }
  if (!pkg) {
    throw new RosterError(
      409,
      "ENCRYPTED_PACKAGE_MISSING",
      "Encrypted package must exist before exporting centre pre-distribution bundle"
    );
  }
  if (!commitmentCheck.verified) {
    throw new RosterError(
      409,
      "COMMITMENT_NOT_VERIFIED",
      "Assignment commitment failed verification"
    );
  }

  await prisma.centreExamRuntime.upsert({
    where: { examId_centreId: { examId: exam.id, centreId: centre.id } },
    create: {
      examId: exam.id,
      centreId: centre.id,
      runtimeMode: "LOCAL_LAN_RUNTIME",
      status: "PRE_STAGED",
    },
    update: {
      status: "PRE_STAGED",
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: "CENTRE_OPERATOR",
    action: "EXPORT_CENTRE_PRE_DISTRIBUTION_BUNDLE",
    resourceType: "Centre",
    resourceId: centre.id,
    outcome: "ALLOWED",
    metadata: {
      examId: exam.id,
      workstationCount: workstations.length,
      candidateCount: candidates.length,
      packageId: pkg.id,
    },
  });

  return {
    bundleVersion: "gp-centre-bundle-v1",
    exportedAtIso: new Date().toISOString(),
    exam: {
      id: exam.id,
      name: exam.name,
      instructions: exam.description?.split(/(?:^|\n\n)Instructions: /).slice(1).join("\n\n") || undefined,
      releaseTimeIso: exam.releaseTime.toISOString(),
      startTimeIso: exam.startTime.toISOString(),
      endTimeIso: exam.endTime.toISOString(),
      durationMinutes: exam.durationMinutes,
      questionCount: exam.questionCount,
      status: exam.status,
    },
    centre,
    encryptedPackage: {
      id: pkg.id,
      examId: pkg.examId,
      centreId: pkg.centreId,
      paperId: pkg.paperId,
      packageVersion: pkg.packageVersion,
      algorithm: pkg.algorithm,
      protocolVersion: pkg.protocolVersion,
      ephemeralPublicKeyPem: pkg.ephemeralPublicKeyPem,
      ivBase64: pkg.ivBase64,
      authTagBase64: pkg.authTagBase64,
      aad: pkg.aad,
      ciphertextBase64: pkg.ciphertextBase64,
      ciphertextSha256: pkg.ciphertextSha256,
      assetHashesJson: pkg.assetHashesJson,
      manifestJson: pkg.manifestJson,
      manifestHash: pkg.manifestHash,
      manifestSignature: pkg.manifestSignature,
      signingKeyId: pkg.signingKeyId,
      publicKeyFingerprint: pkg.publicKeyFingerprint,
      commitmentHash: pkg.commitmentHash,
    },
    workstations,
    candidates: candidates.map((c) => ({
      ...c,
      operatorConfirmedAt: c.operatorConfirmedAt?.toISOString() ?? null,
    })),
  };
}
