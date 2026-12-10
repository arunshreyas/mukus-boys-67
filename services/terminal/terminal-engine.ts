import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { decryptQuestionContent } from "@/services/crypto/question-cipher";
import type { EncryptedEnvelope } from "@/services/ingestion/types";
import { verifyTrustedTimeAuthorizationRecord } from "@/services/time-authority/tta-service";
import { authenticateWorkstationDevice } from "@/services/workstations/workstation-service";
import {
  ALLOWED_SESSION_EVENTS,
  computeAuthoritativeDeadline,
} from "@/services/attempts/attempt-engine";
import { evaluateCandidateAttempt } from "@/services/evaluation/evaluator";
import { hashCandidateLookupCode } from "@/services/candidates/roster-service";

export class TerminalError extends Error {
  readonly status: 401 | 403 | 404 | 409 | 422;
  readonly code: string;

  constructor(
    status: 401 | 403 | 404 | 409 | 422,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface WorkstationSessionClaims {
  v: 1;
  candidateId: string;
  examId: string;
  centreId: string;
  workstationId: string;
  workstationCode: string;
  seatNumber: number;
  rollNumber: string;
  expUnix: number;
}

function resolveSessionSigningSecret(): string {
  const configured = process.env.WORKSTATION_SESSION_SECRET;
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === "production") {
    throw new TerminalError(
      422,
      "SESSION_SECRET_MISSING",
      "WORKSTATION_SESSION_SECRET is required in production"
    );
  }
  return "ghost-paper-dev-only-workstation-session-secret-v1";
}

export function signWorkstationSessionToken(
  claims: Omit<WorkstationSessionClaims, "v" | "expUnix">,
  ttlSeconds = 8 * 3600,
  signingSecret = resolveSessionSigningSecret()
): string {
  const payload: WorkstationSessionClaims = {
    ...claims,
    v: 1,
    expUnix: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", signingSecret)
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${sig}`;
}

export function verifyWorkstationSessionToken(token: string, signingSecret = resolveSessionSigningSecret()): WorkstationSessionClaims {
  const parts = token.split(".");
  if (parts.length !== 2) {
    throw new TerminalError(401, "INVALID_TERMINAL_SESSION", "Malformed workstation session token");
  }
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac("sha256", signingSecret)
    .update(payloadB64)
    .digest("base64url");

  const actualBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    throw new TerminalError(401, "INVALID_TERMINAL_SESSION", "Workstation session signature mismatch");
  }

  let claims: WorkstationSessionClaims;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    throw new TerminalError(401, "INVALID_TERMINAL_SESSION", "Invalid workstation session payload");
  }
  if (claims.v !== 1 || !claims.candidateId || !claims.workstationId || !claims.examId) {
    throw new TerminalError(401, "INVALID_TERMINAL_SESSION", "Incomplete workstation session claims");
  }
  if (Math.floor(Date.now() / 1000) > claims.expUnix) {
    throw new TerminalError(401, "TERMINAL_SESSION_EXPIRED", "Workstation session token expired");
  }
  return claims;
}

/**
 * Deterministic candidate question order seeded by (candidateId, examId),
 * preserving the exact immutable 90-question centre Paper set.
 */
export function buildShuffledQuestionOrder(
  questionIds: readonly string[],
  candidateId: string,
  examId: string
): string[] {
  const arr = [...questionIds];
  let seed = crypto
    .createHash("sha256")
    .update(`${examId}:${candidateId}`)
    .digest()
    .readUInt32BE(0) || 1;
  const nextRand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function identifyCandidateAtWorkstation(params: {
  workstationCode: string;
  deviceSecret: string;
  examId: string;
  rollNumber: string;
  fullName: string;
  requireOperatorConfirmation?: boolean;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const device = await authenticateWorkstationDevice({
    workstationCode: params.workstationCode,
    deviceSecret: params.deviceSecret,
    requestId,
  });

  const roll = params.rollNumber.trim().toUpperCase();
  const providedName = params.fullName.trim().replace(/\s+/g, " ").toLowerCase();

  const [exam, candidate] = await Promise.all([
    prisma.exam.findUnique({
      where: { id: params.examId },
      select: {
        id: true,
        name: true,
        status: true,
        releaseTime: true,
        startTime: true,
        endTime: true,
        durationMinutes: true,
        questionCount: true,
      },
    }),
    prisma.examCandidate.findUnique({
      where: { examId_rollNumber: { examId: params.examId, rollNumber: roll } },
      include: {
        attempt: { select: { id: true, attemptStatus: true } },
      },
    }),
  ]);

  if (!exam || exam.status === "DRAFT" || exam.status === "CANCELLED") {
    throw new TerminalError(404, "EXAM_UNAVAILABLE", "Examination not available on this terminal");
  }

  if (!candidate) {
    await recordAuditEvent({
      requestId,
      actorId: device.workstationId,
      actorRole: "WORKSTATION_DEVICE",
      action: "CANDIDATE_IDENTIFICATION",
      resourceType: "Workstation",
      resourceId: device.workstationId,
      outcome: "DENIED",
      reasonCode: "CANDIDATE_NOT_IN_ROSTER",
      metadata: { examId: exam.id, centreId: device.centreId, rollNumber: roll },
    });
    throw new TerminalError(403, "CANDIDATE_NOT_FOUND", "Candidate roll number not found in roster");
  }

  if (candidate.centreId !== device.centreId) {
    await recordAuditEvent({
      requestId,
      actorId: device.workstationId,
      actorRole: "WORKSTATION_DEVICE",
      action: "CANDIDATE_IDENTIFICATION",
      resourceType: "ExamCandidate",
      resourceId: candidate.id,
      outcome: "DENIED",
      reasonCode: "WRONG_CENTRE_CANDIDATE",
      metadata: {
        deviceCentreId: device.centreId,
        candidateCentreId: candidate.centreId,
      },
    });
    throw new TerminalError(
      403,
      "WRONG_CENTRE",
      "Candidate is assigned to a different examination centre"
    );
  }

  if (candidate.workstationId !== device.workstationId) {
    await recordAuditEvent({
      requestId,
      actorId: device.workstationId,
      actorRole: "WORKSTATION_DEVICE",
      action: "CANDIDATE_IDENTIFICATION",
      resourceType: "ExamCandidate",
      resourceId: candidate.id,
      outcome: "DENIED",
      reasonCode: "WRONG_SEAT_WORKSTATION",
      metadata: {
        deviceSeat: device.seatNumber,
        assignedSeat: candidate.seatNumber,
      },
    });
    throw new TerminalError(
      403,
      "WRONG_WORKSTATION_SEAT",
      `Candidate is assigned to seat ${candidate.seatNumber ?? "unassigned"}, not ${device.code} (seat ${device.seatNumber})`
    );
  }

  const expectedName = candidate.fullName.trim().replace(/\s+/g, " ").toLowerCase();
  if (expectedName !== providedName) {
    await recordAuditEvent({
      requestId,
      actorId: device.workstationId,
      actorRole: "WORKSTATION_DEVICE",
      action: "CANDIDATE_IDENTIFICATION",
      resourceType: "ExamCandidate",
      resourceId: candidate.id,
      outcome: "DENIED",
      reasonCode: "CANDIDATE_NAME_MISMATCH",
    });
    throw new TerminalError(
      403,
      "NAME_MISMATCH",
      "Candidate full name does not match the authorised examination roster"
    );
  }

  if (candidate.eligibilityStatus !== "ELIGIBLE") {
    throw new TerminalError(
      403,
      "CANDIDATE_INELIGIBLE",
      `Candidate eligibility status is ${candidate.eligibilityStatus}`
    );
  }

  if (
    (params.requireOperatorConfirmation ?? true) &&
    candidate.attendanceStatus !== "PRESENT" &&
    !candidate.operatorConfirmedAt
  ) {
    throw new TerminalError(
      403,
      "OPERATOR_CONFIRMATION_REQUIRED",
      "Centre operator must confirm candidate attendance and identity before starting"
    );
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.examCandidate.update({
      where: { id: candidate.id },
      data: { verifiedAt: now },
    }),
    prisma.workstation.update({
      where: { id: device.workstationId },
      data: {
        operationalStatus:
          candidate.attempt?.attemptStatus === "IN_PROGRESS"
            ? "IN_PROGRESS"
            : candidate.attempt?.attemptStatus === "SUBMITTED" ||
                candidate.attempt?.attemptStatus === "EVALUATED"
              ? "SUBMITTED"
              : "CANDIDATE_VERIFIED",
        currentExamId: exam.id,
      },
    }),
  ]);

  const sessionToken = signWorkstationSessionToken({
    candidateId: candidate.id,
    examId: exam.id,
    centreId: device.centreId,
    workstationId: device.workstationId,
    workstationCode: device.code,
    seatNumber: device.seatNumber,
    rollNumber: candidate.rollNumber,
  });

  await recordAuditEvent({
    requestId,
    actorId: device.workstationId,
    actorRole: "WORKSTATION_DEVICE",
    action: "CANDIDATE_WORKSTATION_VERIFIED",
    resourceType: "ExamCandidate",
    resourceId: candidate.id,
    outcome: "ALLOWED",
    metadata: {
      examId: exam.id,
      centreId: device.centreId,
      workstationCode: device.code,
      seatNumber: device.seatNumber,
      rollNumber: candidate.rollNumber,
    },
  });

  return {
    sessionToken,
    workstation: {
      id: device.workstationId,
      code: device.code,
      seatNumber: device.seatNumber,
      centreId: device.centreId,
      centreCode: device.centreCode,
      centreName: device.centreName,
      centreLocation: device.centreLocation,
    },
    candidate: {
      id: candidate.id,
      rollNumber: candidate.rollNumber,
      fullName: candidate.fullName,
      seatNumber: candidate.seatNumber,
      attendanceStatus: candidate.attendanceStatus,
      existingAttemptStatus: candidate.attempt?.attemptStatus ?? null,
    },
    exam: {
      id: exam.id,
      name: exam.name,
      status: exam.status,
      releaseTimeIso: exam.releaseTime.toISOString(),
      startTimeIso: exam.startTime.toISOString(),
      endTimeIso: exam.endTime.toISOString(),
      durationMinutes: exam.durationMinutes,
      questionCount: exam.questionCount,
    },
  };
}

export async function getWorkstationWaitingRoomStatus(params: {
  sessionToken: string;
  nowOverrideForTest?: Date;
}) {
  const claims = verifyWorkstationSessionToken(params.sessionToken);
  const now = params.nowOverrideForTest ?? new Date();

  const [exam, candidate, tta, attempt, releaseEnvelope] = await Promise.all([
    prisma.exam.findUnique({
      where: { id: claims.examId },
      include: { assignmentCommitment: { select: { commitmentHash: true } } },
    }),
    prisma.examCandidate.findUnique({
      where: { id: claims.candidateId },
      select: {
        id: true,
        centreId: true,
        workstationId: true,
        paperId: true,
        eligibilityStatus: true,
        attendanceStatus: true,
      },
    }),
    prisma.trustedTimeAuthorization.findUnique({ where: { examId: claims.examId } }),
    prisma.candidateAttempt.findUnique({
      where: { candidateId: claims.candidateId },
      select: { id: true, attemptStatus: true, startedAt: true, deadline: true },
    }),
    prisma.releaseEnvelope.findUnique({
      where: { examId_centreId: { examId: claims.examId, centreId: claims.centreId } },
      select: { id: true, channel: true, issuedAt: true },
    }),
  ]);

  if (!exam || !candidate || candidate.centreId !== claims.centreId) {
    throw new TerminalError(404, "SESSION_RESOURCE_MISSING", "Exam or candidate session invalid");
  }

  const paperAssigned = Boolean(candidate.paperId);
  const releaseAuthorized =
    (exam.status === "RELEASED" || exam.status === "IN_PROGRESS") &&
    Boolean(exam.assignmentCommitment) &&
    Boolean(releaseEnvelope);
  const trustedTimeAuthorized = Boolean(
    tta &&
      tta.status === "AUTHORIZED" &&
      verifyTrustedTimeAuthorizationRecord(tta) &&
      now.getTime() >= exam.releaseTime.getTime()
  );
  const withinExamWindow =
    now.getTime() >= exam.startTime.getTime() && now.getTime() <= exam.endTime.getTime();

  let blockingReason: string | null = null;
  if (!paperAssigned) {
    blockingReason = "PAPER_NOT_ASSIGNED";
  } else if (!releaseAuthorized || !trustedTimeAuthorized) {
    blockingReason = "PAPER_NOT_RELEASED_FOR_CENTRE";
  } else if (now.getTime() < exam.startTime.getTime()) {
    blockingReason = "BEFORE_EXAM_START_TIME";
  } else if (now.getTime() > exam.endTime.getTime()) {
    blockingReason = "EXAM_WINDOW_CLOSED";
  } else if (candidate.eligibilityStatus !== "ELIGIBLE") {
    blockingReason = "CANDIDATE_INELIGIBLE";
  }

  const canStart =
    paperAssigned &&
    releaseAuthorized &&
    trustedTimeAuthorized &&
    withinExamWindow &&
    candidate.eligibilityStatus === "ELIGIBLE";

  return {
    examId: exam.id,
    examName: exam.name,
    examStatus: exam.status,
    centreId: claims.centreId,
    workstationCode: claims.workstationCode,
    seatNumber: claims.seatNumber,
    durationMinutes: exam.durationMinutes,
    releaseTimeIso: exam.releaseTime.toISOString(),
    startTimeIso: exam.startTime.toISOString(),
    endTimeIso: exam.endTime.toISOString(),
    serverTimeIso: now.toISOString(),
    paperAssigned,
    releaseAuthorized,
    trustedTimeAuthorized,
    withinExamWindow,
    canStart,
    blockingReason,
    existingAttemptId: attempt?.id ?? null,
    existingAttemptStatus: attempt?.attemptStatus ?? null,
    instructions: [
      `This centre workstation (${claims.workstationCode}) serves only the assigned national examination.`,
      `Paper unlock occurs at release time T, and answering opens strictly at ${exam.startTime.toISOString()}.`,
      `Duration: ${exam.durationMinutes} minutes (${exam.questionCount} questions). Answers save automatically with revision verification.`,
    ],
  };
}

export async function startOrResumeCandidateAttempt(params: {
  sessionToken: string;
  shuffleQuestionOrder?: boolean;
  nowOverrideForTest?: Date;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const claims = verifyWorkstationSessionToken(params.sessionToken);
  const now = params.nowOverrideForTest ?? new Date();

  const existing = await prisma.candidateAttempt.findUnique({
    where: { examId_candidateId: { examId: claims.examId, candidateId: claims.candidateId } },
  });
  if (existing && existing.attemptStatus === "IN_PROGRESS") {
    return existing;
  }
  if (
    existing &&
    ["SUBMITTED", "AUTO_SUBMITTED", "EVALUATED", "CANCELLED"].includes(existing.attemptStatus)
  ) {
    throw new TerminalError(
      409,
      "ATTEMPT_ALREADY_FINALIZED",
      `Candidate attempt is already finalized (${existing.attemptStatus})`
    );
  }

  const wr = await getWorkstationWaitingRoomStatus({
    sessionToken: params.sessionToken,
    nowOverrideForTest: now,
  });
  if (!wr.canStart) {
    throw new TerminalError(
      403,
      wr.blockingReason ?? "EXAM_NOT_STARTED",
      `Examination cannot start: ${wr.blockingReason}`
    );
  }

  const [candidate, exam] = await Promise.all([
    prisma.examCandidate.findUniqueOrThrow({
      where: { id: claims.candidateId },
      select: { id: true, paperId: true, centreId: true, workstationId: true },
    }),
    prisma.exam.findUniqueOrThrow({
      where: { id: claims.examId },
      select: { id: true, durationMinutes: true, endTime: true, status: true },
    }),
  ]);

  let questionOrderJson: string[] | null = null;
  if (params.shuffleQuestionOrder && candidate.paperId) {
    const pq = await prisma.paperQuestion.findMany({
      where: { paperId: candidate.paperId },
      orderBy: { position: "asc" },
      select: { questionId: true },
    });
    questionOrderJson = buildShuffledQuestionOrder(
      pq.map((p) => p.questionId),
      candidate.id,
      exam.id
    );
  }

  const deadline = computeAuthoritativeDeadline({
    startedAt: now,
    durationMinutes: exam.durationMinutes,
    examEndTime: exam.endTime,
  });

  const attempt = await prisma.candidateAttempt.upsert({
    where: { examId_candidateId: { examId: exam.id, candidateId: candidate.id } },
    create: {
      examId: exam.id,
      candidateId: candidate.id,
      centreId: candidate.centreId,
      workstationId: claims.workstationId,
      paperId: candidate.paperId,
      questionOrderJson: questionOrderJson ?? undefined,
      attemptStatus: "IN_PROGRESS",
      startedAt: now,
      deadline,
      originChannel: "ONLINE_DIRECT",
      syncStatus: "CENTRAL_LIVE",
    },
    update: {},
  });

  await Promise.all([
    prisma.workstation.update({
      where: { id: claims.workstationId },
      data: { operationalStatus: "IN_PROGRESS", currentExamId: exam.id },
    }),
    exam.status === "RELEASED"
      ? prisma.exam.updateMany({
          where: { id: exam.id, status: "RELEASED" },
          data: { status: "IN_PROGRESS" },
        })
      : Promise.resolve(),
  ]);

  await recordAuditEvent({
    requestId,
    actorId: claims.workstationId,
    actorRole: "WORKSTATION_DEVICE",
    action: "CANDIDATE_EXAM_STARTED",
    resourceType: "CandidateAttempt",
    resourceId: attempt.id,
    outcome: "ALLOWED",
    metadata: {
      examId: exam.id,
      centreId: claims.centreId,
      candidateId: candidate.id,
      seatNumber: claims.seatNumber,
      deadlineIso: deadline.toISOString(),
    },
  });

  return attempt;
}

export async function getCandidateAttemptQuestions(params: {
  sessionToken: string;
  nowOverrideForTest?: Date;
}) {
  const claims = verifyWorkstationSessionToken(params.sessionToken);
  const now = params.nowOverrideForTest ?? new Date();

  const attempt = await prisma.candidateAttempt.findUnique({
    where: { examId_candidateId: { examId: claims.examId, candidateId: claims.candidateId } },
    include: {
      exam: { select: { id: true, name: true, status: true, durationMinutes: true } },
      answers: {
        select: { questionId: true, selectedOption: true, markedForReview: true, revision: true },
      },
    },
  });
  if (!attempt) {
    throw new TerminalError(404, "ATTEMPT_NOT_FOUND", "Start examination before loading questions");
  }
  if (attempt.attemptStatus !== "IN_PROGRESS") {
    throw new TerminalError(409, "ATTEMPT_NOT_ACTIVE", `Attempt is ${attempt.attemptStatus}`);
  }
  if (!attempt.paperId) {
    throw new TerminalError(409, "PAPER_NOT_ASSIGNED", "No paper assigned to attempt");
  }
  if (attempt.deadline && now.getTime() > attempt.deadline.getTime()) {
    throw new TerminalError(409, "ATTEMPT_EXPIRED", "Authoritative examination deadline passed");
  }

  const paperQuestions = await prisma.paperQuestion.findMany({
    where: { paperId: attempt.paperId },
    orderBy: { position: "asc" },
    include: {
      question: {
        select: {
          id: true,
          version: true,
          subject: true,
          contentFingerprint: true,
          encryptedContent: true,
          hasImages: true,
          hasMathML: true,
          hasHtml: true,
          topic: { select: { code: true, name: true } },
        },
      },
    },
  });

  const savedByQ = new Map(attempt.answers.map((a) => [a.questionId, a]));
  const pqById = new Map(paperQuestions.map((p) => [p.questionId, p]));
  const orderIds =
    Array.isArray(attempt.questionOrderJson) &&
    attempt.questionOrderJson.length === paperQuestions.length
      ? (attempt.questionOrderJson as string[])
      : paperQuestions.map((p) => p.questionId);

  const questions = orderIds.map((qId, idx) => {
    const pq = pqById.get(qId)!;
    const q = pq.question;
    const decrypted = decryptQuestionContent(
      q.encryptedContent as unknown as EncryptedEnvelope,
      q.contentFingerprint,
      q.version
    );
    const saved = savedByQ.get(q.id);
    return {
      questionId: q.id,
      questionNumber: idx + 1,
      questionVersion: pq.questionVersion,
      topicCode: q.topic.code,
      topicName: q.topic.name,
      subject: q.subject,
      blocks: decrypted.blocks,
      options: decrypted.options.map((o) => ({ id: o.id, blocks: o.blocks })),
      hasImages: q.hasImages,
      hasMathML: q.hasMathML,
      hasHtml: q.hasHtml,
      savedAnswer: saved?.selectedOption ?? null,
      markedForReview: saved?.markedForReview ?? false,
      revision: saved?.revision ?? 0,
    };
  });

  return {
    attemptId: attempt.id,
    examId: attempt.exam.id,
    examName: attempt.exam.name,
    centreId: claims.centreId,
    workstationCode: claims.workstationCode,
    seatNumber: claims.seatNumber,
    startedAt: attempt.startedAt?.toISOString() ?? null,
    deadline: attempt.deadline?.toISOString() ?? null,
    serverTime: now.toISOString(),
    questionCount: questions.length,
    questions,
  };
}

export async function saveCandidateAnswer(params: {
  sessionToken: string;
  questionId: string;
  selectedOption: string;
  markedForReview?: boolean;
  expectedRevision?: number;
  nowOverrideForTest?: Date;
}) {
  const claims = verifyWorkstationSessionToken(params.sessionToken);
  const now = params.nowOverrideForTest ?? new Date();

  const attempt = await prisma.candidateAttempt.findUnique({
    where: { examId_candidateId: { examId: claims.examId, candidateId: claims.candidateId } },
    select: {
      id: true,
      paperId: true,
      attemptStatus: true,
      deadline: true,
    },
  });
  if (!attempt || attempt.attemptStatus !== "IN_PROGRESS" || !attempt.paperId) {
    throw new TerminalError(409, "ATTEMPT_NOT_ACTIVE", "Candidate attempt is not active");
  }
  if (attempt.deadline && now.getTime() > attempt.deadline.getTime()) {
    throw new TerminalError(409, "ATTEMPT_DEADLINE_EXCEEDED", "Examination deadline expired");
  }

  const pq = await prisma.paperQuestion.findUnique({
    where: { paperId_questionId: { paperId: attempt.paperId, questionId: params.questionId } },
    select: { questionVersion: true },
  });
  if (!pq) {
    throw new TerminalError(422, "QUESTION_NOT_IN_PAPER", "Question does not belong to centre paper");
  }

  const existing = await prisma.candidateAnswer.findUnique({
    where: { attemptId_questionId: { attemptId: attempt.id, questionId: params.questionId } },
  });
  if (
    params.expectedRevision !== undefined &&
    existing &&
    existing.revision !== params.expectedRevision
  ) {
    throw new TerminalError(409, "STALE_ANSWER_REVISION", "Newer answer revision exists");
  }

  const nextRevision = (existing?.revision ?? 0) + 1;
  const saved = await prisma.$transaction(async (tx) => {
    const ans = await tx.candidateAnswer.upsert({
      where: { attemptId_questionId: { attemptId: attempt.id, questionId: params.questionId } },
      create: {
        attemptId: attempt.id,
        questionId: params.questionId,
        questionVersion: pq.questionVersion,
        selectedOption: params.selectedOption,
        markedForReview: params.markedForReview ?? false,
        revision: 1,
        answeredAt: now,
      },
      update: {
        selectedOption: params.selectedOption,
        markedForReview: params.markedForReview ?? existing?.markedForReview ?? false,
        revision: nextRevision,
        answeredAt: now,
      },
    });
    await tx.candidateAttempt.update({
      where: { id: attempt.id },
      data: { lastSavedAt: now },
    });
    return ans;
  });

  return {
    attemptId: attempt.id,
    questionId: saved.questionId,
    selectedOption: saved.selectedOption,
    markedForReview: saved.markedForReview,
    revision: saved.revision,
    savedAt: saved.updatedAt.toISOString(),
  };
}

export async function recordCandidateSessionEvent(params: {
  sessionToken: string;
  eventType: string;
  clientTimestamp?: Date;
  metadata?: Record<string, unknown>;
}) {
  const claims = verifyWorkstationSessionToken(params.sessionToken);
  if (!ALLOWED_SESSION_EVENTS.has(params.eventType)) {
    throw new TerminalError(422, "INVALID_EVENT_TYPE", "Unsupported telemetry event type");
  }
  const attempt = await prisma.candidateAttempt.findUnique({
    where: { examId_candidateId: { examId: claims.examId, candidateId: claims.candidateId } },
    select: { id: true },
  });
  if (!attempt) {
    throw new TerminalError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
  }
  const event = await prisma.candidateSessionEvent.create({
    data: {
      attemptId: attempt.id,
      eventType: params.eventType,
      clientTimestamp: params.clientTimestamp ?? null,
      metadata: (params.metadata ?? {}) as object,
      reviewStatus: "UNREVIEWED",
    },
  });
  return { id: event.id, eventType: event.eventType, nonConclusiveSignal: true };
}

export async function submitCandidateAttempt(params: {
  sessionToken: string;
  reason?: string;
  nowOverrideForTest?: Date;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const claims = verifyWorkstationSessionToken(params.sessionToken);
  const now = params.nowOverrideForTest ?? new Date();

  const attempt = await prisma.candidateAttempt.findUnique({
    where: { examId_candidateId: { examId: claims.examId, candidateId: claims.candidateId } },
    include: { answers: true },
  });
  if (!attempt) {
    throw new TerminalError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
  }

  if (["SUBMITTED", "AUTO_SUBMITTED", "EVALUATED"].includes(attempt.attemptStatus)) {
    return {
      attemptId: attempt.id,
      status: attempt.attemptStatus,
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      answeredCount: attempt.answers.filter((a) => a.selectedOption !== "").length,
      idempotentReplay: true,
    };
  }

  const submittedAt =
    attempt.deadline && now.getTime() > attempt.deadline.getTime() ? attempt.deadline : now;

  await prisma.$transaction([
    prisma.candidateAttempt.update({
      where: { id: attempt.id },
      data: {
        attemptStatus: "SUBMITTED",
        submittedAt,
        submissionReason: params.reason ?? "CANDIDATE_SUBMITTED",
      },
    }),
    prisma.workstation.update({
      where: { id: claims.workstationId },
      data: { operationalStatus: "SUBMITTED" },
    }),
  ]);

  await evaluateCandidateAttempt({
    attemptId: attempt.id,
    actorId: claims.workstationId,
    requestId,
  });

  await recordAuditEvent({
    requestId,
    actorId: claims.workstationId,
    actorRole: "WORKSTATION_DEVICE",
    action: "CANDIDATE_ATTEMPT_SUBMITTED",
    resourceType: "CandidateAttempt",
    resourceId: attempt.id,
    outcome: "ALLOWED",
    metadata: {
      examId: attempt.examId,
      centreId: attempt.centreId,
      candidateId: attempt.candidateId,
      workstationCode: claims.workstationCode,
    },
  });

  return {
    attemptId: attempt.id,
    status: "SUBMITTED",
    submittedAt: submittedAt.toISOString(),
    answeredCount: attempt.answers.filter((a) => a.selectedOption !== "").length,
    idempotentReplay: false,
  };
}

export async function lookupPublishedCandidateResult(params: {
  examId: string;
  rollNumber: string;
  lookupCode: string;
}) {
  const roll = params.rollNumber.trim().toUpperCase();
  const candidate = await prisma.examCandidate.findUnique({
    where: { examId_rollNumber: { examId: params.examId, rollNumber: roll } },
    include: {
      exam: { select: { id: true, name: true, startTime: true } },
      centre: { select: { code: true, name: true } },
      result: {
        include: {
          topicPerformances: {
            include: { topic: { select: { code: true, name: true } } },
          },
        },
      },
    },
  });

  if (!candidate || !candidate.resultLookupCodeHash) {
    throw new TerminalError(403, "RESULT_ACCESS_DENIED", "Invalid candidate result credentials");
  }

  const providedHash = hashCandidateLookupCode(roll, params.lookupCode);
  const actualBuf = Buffer.from(providedHash, "hex");
  const expectedBuf = Buffer.from(candidate.resultLookupCodeHash, "hex");
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    throw new TerminalError(403, "RESULT_ACCESS_DENIED", "Invalid candidate result credentials");
  }

  if (!candidate.result || candidate.result.publicationStatus !== "PUBLISHED") {
    throw new TerminalError(404, "RESULT_NOT_PUBLISHED", "Result has not been published yet");
  }

  return {
    examId: candidate.exam.id,
    examName: candidate.exam.name,
    rollNumber: candidate.rollNumber,
    fullName: candidate.fullName,
    centreCode: candidate.centre.code,
    centreName: candidate.centre.name,
    seatNumber: candidate.seatNumber,
    score: candidate.result.score,
    maxScore: candidate.result.maxScore,
    percentage: candidate.result.percentage,
    correctCount: candidate.result.correctCount,
    incorrectCount: candidate.result.incorrectCount,
    unansweredCount: candidate.result.unansweredCount,
    publishedAt: candidate.result.publishedAt?.toISOString() ?? null,
    topicPerformances: candidate.result.topicPerformances.map((tp) => ({
      topicCode: tp.topic.code,
      topicName: tp.topic.name,
      score: tp.score,
      maxScore: tp.maxScore,
      correctAnswers: tp.correctAnswers,
    })),
  };
}
