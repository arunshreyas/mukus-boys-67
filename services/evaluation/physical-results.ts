import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

export class PhysicalResultError extends Error {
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

export async function submitIndividualPhysicalResult(params: {
  examId: string;
  centreId: string;
  operatorId: string;
  registrationCode: string;
  score: number;
  maxScore: number;
  attendanceStatus?: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  if (
    !Number.isInteger(params.score) ||
    !Number.isInteger(params.maxScore) ||
    params.maxScore <= 0 ||
    params.score < 0 ||
    params.score > params.maxScore
  ) {
    throw new PhysicalResultError(
      422,
      "INVALID_SCORE_RANGE",
      `Score (${params.score}) must be an integer between 0 and maxScore (${params.maxScore})`
    );
  }

  const profile = await prisma.studentProfile.findUnique({
    where: { registrationCode: params.registrationCode.trim().toUpperCase() },
    select: { userId: true },
  });
  if (!profile) {
    throw new PhysicalResultError(
      404,
      "STUDENT_NOT_FOUND",
      `No student found with registrationCode ${params.registrationCode}`
    );
  }

  const enrollment = await prisma.examEnrollment.findUnique({
    where: {
      studentId_examId: { studentId: profile.userId, examId: params.examId },
    },
  });
  if (!enrollment) {
    throw new PhysicalResultError(
      404,
      "ENROLLMENT_NOT_FOUND",
      "Student is not enrolled in this examination"
    );
  }
  if (enrollment.centreId !== params.centreId) {
    throw new PhysicalResultError(
      403,
      "CROSS_CENTRE_RESULT_FORBIDDEN",
      "Centre operator cannot submit physical results for another centre's student"
    );
  }

  const existing = await prisma.examResult.findUnique({
    where: {
      studentId_examId: { studentId: profile.userId, examId: params.examId },
    },
  });
  if (existing) {
    throw new PhysicalResultError(
      409,
      "DUPLICATE_RESULT",
      "A result already exists for this student and examination"
    );
  }

  const percentage = Number(((params.score / params.maxScore) * 100).toFixed(2));
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    await tx.examEnrollment.update({
      where: { id: enrollment.id },
      data: {
        attendanceStatus: params.attendanceStatus ?? "PRESENT",
        enrollmentStatus: "COMPLETED",
        status: "COMPLETED",
      },
    });

    // Total-only submission: never fabricate question-level or topic-level counts
    return tx.examResult.create({
      data: {
        enrollmentId: enrollment.id,
        studentId: profile.userId,
        examId: params.examId,
        paperId: enrollment.paperId,
        score: params.score,
        maxScore: params.maxScore,
        percentage,
        evaluationSource: "CENTRE_SUBMITTED_TOTAL",
        publicationStatus: "PENDING_REVIEW",
        evaluatedAt: now,
      },
    });
  });

  await recordAuditEvent({
    requestId,
    actorId: params.operatorId,
    actorRole: "CENTRE_OPERATOR",
    action: "CENTRE_SUBMIT_PHYSICAL_RESULT",
    resourceType: "ExamResult",
    resourceId: result.id,
    outcome: "ALLOWED",
    metadata: {
      examId: params.examId,
      centreId: params.centreId,
    },
  });

  return result;
}

export interface ParsedCsvRow {
  rowNumber: number;
  registrationCode: string;
  examId: string;
  centreCode: string;
  score: number;
  maxScore: number;
  attendanceStatus: string;
}

export function parsePhysicalResultCsv(csvText: string): {
  rows: ParsedCsvRow[];
  parseErrors: Array<{ rowNumber: number; message: string }>;
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) {
    return {
      rows: [],
      parseErrors: [{ rowNumber: 0, message: "CSV payload is empty" }],
    };
  }

  const header = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const idxReg = header.indexOf("registrationcode");
  const idxExam = header.indexOf("examid");
  const idxCentre = header.indexOf("centrecode");
  const idxScore = header.indexOf("score");
  const idxMax = header.indexOf("maxscore");
  const idxAtt = header.indexOf("attendancestatus");

  if (idxReg < 0 || idxExam < 0 || idxCentre < 0 || idxScore < 0 || idxMax < 0) {
    return {
      rows: [],
      parseErrors: [
        {
          rowNumber: 1,
          message:
            "Required CSV headers: registrationCode,examId,centreCode,score,maxScore[,attendanceStatus]",
        },
      ],
    };
  }

  const rows: ParsedCsvRow[] = [];
  const parseErrors: Array<{ rowNumber: number; message: string }> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const score = Number(cols[idxScore]);
    const maxScore = Number(cols[idxMax]);
    if (!Number.isInteger(score) || !Number.isInteger(maxScore) || maxScore <= 0 || score < 0 || score > maxScore) {
      parseErrors.push({
        rowNumber: i + 1,
        message: `Invalid score/maxScore: ${cols[idxScore]}/${cols[idxMax]}`,
      });
      continue;
    }
    rows.push({
      rowNumber: i + 1,
      registrationCode: cols[idxReg].toUpperCase(),
      examId: cols[idxExam],
      centreCode: cols[idxCentre].toUpperCase(),
      score,
      maxScore,
      attendanceStatus: idxAtt >= 0 && cols[idxAtt] ? cols[idxAtt].toUpperCase() : "PRESENT",
    });
  }

  return { rows, parseErrors };
}

export async function importPhysicalResultCsvBatch(params: {
  examId: string;
  centreId: string;
  operatorId: string;
  csvText: string;
  dryRun?: boolean;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const centre = await prisma.centre.findUniqueOrThrow({
    where: { id: params.centreId },
    select: { id: true, code: true },
  });

  const { rows, parseErrors } = parsePhysicalResultCsv(params.csvText);
  const validationErrors = [...parseErrors];
  const seenRegs = new Set<string>();
  const validRows: ParsedCsvRow[] = [];

  for (const row of rows) {
    if (row.examId !== params.examId) {
      validationErrors.push({
        rowNumber: row.rowNumber,
        message: `Row examId ${row.examId} does not match ${params.examId}`,
      });
      continue;
    }
    if (row.centreCode !== centre.code) {
      validationErrors.push({
        rowNumber: row.rowNumber,
        message: `Cross-centre row (${row.centreCode}) rejected for centre ${centre.code}`,
      });
      continue;
    }
    if (seenRegs.has(row.registrationCode)) {
      validationErrors.push({
        rowNumber: row.rowNumber,
        message: `Duplicate registrationCode in CSV: ${row.registrationCode}`,
      });
      continue;
    }
    seenRegs.add(row.registrationCode);
    validRows.push(row);
  }

  if (params.dryRun) {
    return {
      dryRun: true,
      validCount: validRows.length,
      errorCount: validationErrors.length,
      validationErrors,
    };
  }

  let persistedCount = 0;
  for (const row of validRows) {
    try {
      await submitIndividualPhysicalResult({
        examId: params.examId,
        centreId: params.centreId,
        operatorId: params.operatorId,
        registrationCode: row.registrationCode,
        score: row.score,
        maxScore: row.maxScore,
        attendanceStatus: row.attendanceStatus,
        requestId,
      });
      persistedCount++;
    } catch (err) {
      validationErrors.push({
        rowNumber: row.rowNumber,
        message: err instanceof Error ? err.message : "Failed to persist row",
      });
    }
  }

  const batch = await prisma.physicalResultBatch.create({
    data: {
      examId: params.examId,
      centreId: params.centreId,
      uploadedBy: params.operatorId,
      validationStatus: validationErrors.length === 0 ? "VALID" : "PARTIAL_ERRORS",
      processingStatus: "PROCESSED",
      resultCount: persistedCount,
      validationErrors:
        validationErrors.length > 0 ? (validationErrors as unknown as object) : undefined,
      reviewStatus: "PENDING_REVIEW",
    },
  });

  return {
    dryRun: false,
    batchId: batch.id,
    persistedCount,
    errorCount: validationErrors.length,
    validationErrors,
  };
}
