import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

export class PublicationError extends Error {
  readonly status: 404 | 409 | 422;
  readonly code: string;

  constructor(status: 404 | 409 | 422, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function publishExamResults(params: {
  examId: string;
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
    select: { id: true },
  });
  if (!exam) {
    throw new PublicationError(404, "EXAM_NOT_FOUND", "Examination not found");
  }

  const now = new Date();
  const latestPub = await prisma.resultPublication.findFirst({
    where: { examId: exam.id },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const nextVersion = (latestPub?.version ?? 0) + 1;

  const [legacyUpd, candUpd, publication] = await prisma.$transaction(async (tx) => {
    const updLegacy = await tx.examResult.updateMany({
      where: {
        examId: exam.id,
        publicationStatus: {
          in: ["EVALUATED", "PENDING_REVIEW", "APPROVED"],
        },
      },
      data: {
        publicationStatus: "PUBLISHED",
        publishedAt: now,
      },
    });

    const updCand = await tx.candidateResult.updateMany({
      where: {
        examId: exam.id,
        publicationStatus: {
          in: ["EVALUATED", "PENDING_REVIEW", "APPROVED"],
        },
      },
      data: {
        publicationStatus: "PUBLISHED",
        publishedAt: now,
      },
    });

    const pub = await tx.resultPublication.create({
      data: {
        examId: exam.id,
        status: "PUBLISHED",
        publishedBy: params.actorId,
        publishedAt: now,
        version: nextVersion,
      },
    });

    return [updLegacy, updCand, pub] as const;
  });

  const totalPublished = legacyUpd.count + candUpd.count;

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: "TRUSTEE",
    action: "EXAM_RESULTS_PUBLISHED",
    resourceType: "ResultPublication",
    resourceId: publication.id,
    outcome: "ALLOWED",
    metadata: {
      examId: exam.id,
      publishedCount: totalPublished,
      candidateResultsPublished: candUpd.count,
      legacyResultsPublished: legacyUpd.count,
      version: nextVersion,
    },
  });

  return {
    examId: exam.id,
    publishedCount: totalPublished,
    candidateResultsPublished: candUpd.count,
    legacyResultsPublished: legacyUpd.count,
    publicationVersion: nextVersion,
    publishedAt: now.toISOString(),
  };
}

export async function correctExamResult(params: {
  resultId: string;
  newScore: number;
  reason: string;
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const existing = await prisma.examResult.findUnique({
    where: { id: params.resultId },
  });
  if (!existing) {
    throw new PublicationError(404, "RESULT_NOT_FOUND", "Result not found");
  }
  if (
    !Number.isInteger(params.newScore) ||
    params.newScore < 0 ||
    params.newScore > existing.maxScore
  ) {
    throw new PublicationError(
      422,
      "INVALID_SCORE",
      `Corrected score must be 0..${existing.maxScore}`
    );
  }

  const percentage = Number(
    ((params.newScore / existing.maxScore) * 100).toFixed(2)
  );

  const updated = await prisma.examResult.update({
    where: { id: existing.id },
    data: {
      score: params.newScore,
      percentage,
      evaluationVersion: { increment: 1 },
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: "TRUSTEE",
    action: "EXAM_RESULT_CORRECTED",
    resourceType: "ExamResult",
    resourceId: updated.id,
    outcome: "ALLOWED",
    reasonCode: params.reason,
    metadata: {
      previousScore: existing.score,
      newScore: params.newScore,
      evaluationVersion: updated.evaluationVersion,
    },
  });

  return updated;
}
