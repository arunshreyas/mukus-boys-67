import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { decryptQuestionContent } from "@/services/crypto/question-cipher";
import type { EncryptedEnvelope } from "@/services/ingestion/types";
import { getDigitalWaitingRoomStatus } from "@/services/attempts/waiting-room";
import { evaluateDigitalAttempt } from "@/services/evaluation/evaluator";

export class AttemptError extends Error {
  readonly status: 403 | 404 | 409 | 422 | 429;
  readonly code: string;

  constructor(
    status: 403 | 404 | 409 | 422 | 429,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const ALLOWED_SESSION_EVENTS = new Set([
  "VISIBILITY_HIDDEN",
  "VISIBILITY_VISIBLE",
  "FULLSCREEN_ENTERED",
  "FULLSCREEN_EXITED",
  "WINDOW_BLUR",
  "WINDOW_FOCUS",
  "PAGE_RELOAD",
  "CONNECTION_LOST",
  "CONNECTION_RESTORED",
]);

/**
 * Fixed-window authoritative deadline: min(startedAt + duration, examEndTime).
 */
export function computeAuthoritativeDeadline(params: {
  startedAt: Date;
  durationMinutes: number;
  examEndTime: Date;
}): Date {
  const durationDeadlineMs =
    params.startedAt.getTime() + params.durationMinutes * 60 * 1000;
  return new Date(Math.min(durationDeadlineMs, params.examEndTime.getTime()));
}

/**
 * Idempotent start or resume of a student's digital examination attempt.
 * Concurrent start calls resolve to the single unique (studentId, examId) attempt.
 * Refreshing never resets `startedAt` or `deadline`.
 */
export async function startOrResumeAttempt(params: {
  studentUserId: string;
  examId: string;
  requestId?: string;
  nowOverrideForTest?: Date;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const now = params.nowOverrideForTest ?? new Date();

  const existing = await prisma.examAttempt.findUnique({
    where: {
      studentId_examId: {
        studentId: params.studentUserId,
        examId: params.examId,
      },
    },
  });

  if (existing && existing.attemptStatus === "IN_PROGRESS") {
    return existing;
  }
  if (
    existing &&
    (existing.attemptStatus === "SUBMITTED" ||
      existing.attemptStatus === "AUTO_SUBMITTED" ||
      existing.attemptStatus === "EVALUATED" ||
      existing.attemptStatus === "CANCELLED")
  ) {
    throw new AttemptError(
      409,
      "ATTEMPT_ALREADY_FINALIZED",
      `Attempt is already finalized (${existing.attemptStatus})`
    );
  }

  const readiness = await getDigitalWaitingRoomStatus({
    studentUserId: params.studentUserId,
    examId: params.examId,
    nowOverrideForTest: now,
  });

  if (!readiness.canStart) {
    throw new AttemptError(
      403,
      readiness.blockingReason ?? "EXAM_NOT_READY",
      `Cannot start examination: ${readiness.blockingReason}`
    );
  }

  const [enrollment, exam] = await Promise.all([
    prisma.examEnrollment.findUniqueOrThrow({
      where: {
        studentId_examId: {
          studentId: params.studentUserId,
          examId: params.examId,
        },
      },
      select: { id: true, paperId: true },
    }),
    prisma.exam.findUniqueOrThrow({
      where: { id: params.examId },
      select: { id: true, durationMinutes: true, endTime: true, status: true },
    }),
  ]);

  const deadline = computeAuthoritativeDeadline({
    startedAt: now,
    durationMinutes: exam.durationMinutes,
    examEndTime: exam.endTime,
  });

  const attempt = await prisma.examAttempt.upsert({
    where: {
      studentId_examId: {
        studentId: params.studentUserId,
        examId: params.examId,
      },
    },
    create: {
      studentId: params.studentUserId,
      examId: params.examId,
      enrollmentId: enrollment.id,
      paperId: enrollment.paperId,
      status: "IN_PROGRESS",
      attemptStatus: "IN_PROGRESS",
      startedAt: now,
      deadline,
    },
    update: {},
  });

  if (exam.status === "RELEASED") {
    await prisma.exam.updateMany({
      where: { id: exam.id, status: "RELEASED" },
      data: { status: "IN_PROGRESS" },
    });
  }

  await recordAuditEvent({
    requestId,
    actorId: params.studentUserId,
    actorRole: "STUDENT",
    action: "DIGITAL_EXAM_ATTEMPT_STARTED",
    resourceType: "ExamAttempt",
    resourceId: attempt.id,
    outcome: "ALLOWED",
    metadata: {
      examId: params.examId,
      paperId: enrollment.paperId,
      deadlineIso: attempt.deadline?.toISOString() ?? null,
    },
  });

  return attempt;
}

/**
 * Delivers authorized question content for an active attempt.
 * Never returns correctOptionId, encryptedAnswerKey, or setter identity.
 */
export async function getAuthorizedAttemptQuestions(params: {
  studentUserId: string;
  attemptId: string;
  nowOverrideForTest?: Date;
}) {
  const now = params.nowOverrideForTest ?? new Date();
  const attempt = await prisma.examAttempt.findUnique({
    where: { id: params.attemptId },
    include: {
      exam: { select: { id: true, name: true, status: true, durationMinutes: true } },
      answers: {
        select: {
          questionId: true,
          selectedOption: true,
          markedForReview: true,
          revision: true,
        },
      },
    },
  });

  if (!attempt) {
    throw new AttemptError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
  }
  if (attempt.studentId !== params.studentUserId) {
    throw new AttemptError(403, "FORBIDDEN", "Cannot access another student's attempt");
  }
  if (
    attempt.exam.status !== "RELEASED" &&
    attempt.exam.status !== "IN_PROGRESS"
  ) {
    throw new AttemptError(403, "EXAM_NOT_RELEASED", "Examination is not released");
  }
  if (attempt.attemptStatus !== "IN_PROGRESS") {
    throw new AttemptError(
      409,
      "ATTEMPT_NOT_ACTIVE",
      `Attempt is ${attempt.attemptStatus}`
    );
  }
  if (!attempt.paperId) {
    throw new AttemptError(409, "PAPER_NOT_ASSIGNED", "No paper assigned to attempt");
  }
  if (attempt.deadline && now.getTime() > attempt.deadline.getTime()) {
    throw new AttemptError(409, "ATTEMPT_EXPIRED", "Examination deadline has passed");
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

  const questions = paperQuestions.map((pq) => {
    const q = pq.question;
    const decrypted = decryptQuestionContent(
      q.encryptedContent as unknown as EncryptedEnvelope,
      q.contentFingerprint,
      q.version
    );
    const saved = savedByQ.get(q.id);
    return {
      questionId: q.id,
      questionNumber: pq.position,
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
    startedAt: attempt.startedAt?.toISOString() ?? null,
    deadline: attempt.deadline?.toISOString() ?? null,
    serverTime: now.toISOString(),
    questionCount: questions.length,
    questions,
  };
}

export async function saveStudentAnswer(params: {
  studentUserId: string;
  attemptId: string;
  questionId: string;
  selectedOption: string;
  markedForReview?: boolean;
  expectedRevision?: number;
  requestId?: string;
  nowOverrideForTest?: Date;
}) {
  const now = params.nowOverrideForTest ?? new Date();
  const attempt = await prisma.examAttempt.findUnique({
    where: { id: params.attemptId },
    select: {
      id: true,
      studentId: true,
      paperId: true,
      attemptStatus: true,
      deadline: true,
    },
  });

  if (!attempt) {
    throw new AttemptError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
  }
  if (attempt.studentId !== params.studentUserId) {
    throw new AttemptError(403, "FORBIDDEN", "Cannot modify another student's attempt");
  }
  if (attempt.attemptStatus !== "IN_PROGRESS") {
    throw new AttemptError(
      409,
      "ATTEMPT_NOT_ACTIVE",
      `Cannot save answer for attempt in status ${attempt.attemptStatus}`
    );
  }
  if (attempt.deadline && now.getTime() > attempt.deadline.getTime()) {
    throw new AttemptError(
      409,
      "ATTEMPT_DEADLINE_EXCEEDED",
      "Authoritative examination deadline has expired"
    );
  }
  if (!attempt.paperId) {
    throw new AttemptError(409, "PAPER_NOT_ASSIGNED", "Attempt has no assigned paper");
  }

  const pq = await prisma.paperQuestion.findUnique({
    where: {
      paperId_questionId: {
        paperId: attempt.paperId,
        questionId: params.questionId,
      },
    },
    include: {
      question: {
        select: {
          version: true,
          contentFingerprint: true,
          encryptedContent: true,
        },
      },
    },
  });

  if (!pq) {
    throw new AttemptError(
      422,
      "QUESTION_NOT_IN_PAPER",
      "Question does not belong to student's assigned paper"
    );
  }

  if (params.selectedOption !== "") {
    const decrypted = decryptQuestionContent(
      pq.question.encryptedContent as unknown as EncryptedEnvelope,
      pq.question.contentFingerprint,
      pq.question.version
    );
    const validIds = new Set(decrypted.options.map((o) => o.id));
    if (!validIds.has(params.selectedOption)) {
      throw new AttemptError(
        422,
        "INVALID_OPTION_ID",
        `Option '${params.selectedOption}' is not valid for this question`
      );
    }
  }

  const existing = await prisma.studentAnswer.findUnique({
    where: {
      attemptId_questionId: {
        attemptId: attempt.id,
        questionId: params.questionId,
      },
    },
  });

  if (
    params.expectedRevision !== undefined &&
    existing &&
    existing.revision !== params.expectedRevision
  ) {
    throw new AttemptError(
      409,
      "STALE_ANSWER_REVISION",
      `Expected revision ${params.expectedRevision}, current is ${existing.revision}`
    );
  }

  const saved = await prisma.$transaction(async (tx) => {
    const ans = existing
      ? await tx.studentAnswer.update({
          where: { id: existing.id },
          data: {
            selectedOption: params.selectedOption,
            markedForReview:
              params.markedForReview ?? existing.markedForReview,
            revision: { increment: 1 },
            answeredAt: now,
          },
        })
      : await tx.studentAnswer.create({
          data: {
            attemptId: attempt.id,
            questionId: params.questionId,
            questionVersion: pq.questionVersion,
            selectedOption: params.selectedOption,
            markedForReview: params.markedForReview ?? false,
            revision: 1,
            answeredAt: now,
          },
        });

    await tx.examAttempt.update({
      where: { id: attempt.id },
      data: { lastSavedAt: now },
    });

    return ans;
  });

  return {
    attemptId: attempt.id,
    questionId: params.questionId,
    selectedOption: saved.selectedOption,
    markedForReview: saved.markedForReview,
    revision: saved.revision,
    savedAt: now.toISOString(),
  };
}

export async function submitAttempt(params: {
  studentUserId: string;
  attemptId: string;
  reason?: string;
  isAutoSubmit?: boolean;
  requestId?: string;
  nowOverrideForTest?: Date;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const now = params.nowOverrideForTest ?? new Date();

  const attempt = await prisma.examAttempt.findUnique({
    where: { id: params.attemptId },
  });
  if (!attempt) {
    throw new AttemptError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
  }
  if (attempt.studentId !== params.studentUserId && !params.isAutoSubmit) {
    throw new AttemptError(403, "FORBIDDEN", "Cannot submit another student's attempt");
  }

  // Idempotent return if already submitted/evaluated
  if (
    attempt.attemptStatus === "SUBMITTED" ||
    attempt.attemptStatus === "AUTO_SUBMITTED" ||
    attempt.attemptStatus === "EVALUATED"
  ) {
    const answerCount = await prisma.studentAnswer.count({
      where: { attemptId: attempt.id, selectedOption: { not: "" } },
    });
    return {
      attemptId: attempt.id,
      examId: attempt.examId,
      attemptStatus: attempt.attemptStatus,
      submittedAt: attempt.submittedAt?.toISOString() ?? null,
      submissionReason: attempt.submissionReason,
      answeredCount: answerCount,
      idempotentReplay: true,
    };
  }

  if (attempt.attemptStatus !== "IN_PROGRESS") {
    throw new AttemptError(
      409,
      "ATTEMPT_NOT_IN_PROGRESS",
      `Cannot submit attempt in status ${attempt.attemptStatus}`
    );
  }

  const nextStatus = params.isAutoSubmit ? "AUTO_SUBMITTED" : "SUBMITTED";
  const submissionReason =
    params.reason ??
    (params.isAutoSubmit ? "AUTHORITATIVE_DEADLINE_EXPIRED" : "MANUAL_SUBMISSION");

  const updated = await prisma.$transaction(async (tx) => {
    const att = await tx.examAttempt.update({
      where: { id: attempt.id },
      data: {
        status: nextStatus,
        attemptStatus: nextStatus,
        submittedAt: now,
        submissionReason,
        attemptVersion: { increment: 1 },
      },
    });
    if (attempt.enrollmentId) {
      await tx.examEnrollment.update({
        where: { id: attempt.enrollmentId },
        data: { enrollmentStatus: "COMPLETED", status: "COMPLETED" },
      });
    }
    return att;
  });

  await recordAuditEvent({
    requestId,
    actorId: params.studentUserId,
    actorRole: "STUDENT",
    action: params.isAutoSubmit
      ? "DIGITAL_EXAM_AUTO_SUBMITTED"
      : "DIGITAL_EXAM_SUBMITTED",
    resourceType: "ExamAttempt",
    resourceId: updated.id,
    outcome: "ALLOWED",
    metadata: { examId: updated.examId, submissionReason },
  });

  // Trigger server-side evaluation (creates ExamResult in EVALUATED state, never PUBLISHED)
  await evaluateDigitalAttempt({ attemptId: updated.id, requestId });

  const answerCount = await prisma.studentAnswer.count({
    where: { attemptId: updated.id, selectedOption: { not: "" } },
  });

  return {
    attemptId: updated.id,
    examId: updated.examId,
    attemptStatus: updated.attemptStatus,
    submittedAt: updated.submittedAt?.toISOString() ?? now.toISOString(),
    submissionReason,
    answeredCount: answerCount,
    idempotentReplay: false,
  };
}

export async function expireOverdueAttempts(nowOverrideForTest?: Date) {
  const now = nowOverrideForTest ?? new Date();
  const overdue = await prisma.examAttempt.findMany({
    where: {
      attemptStatus: "IN_PROGRESS",
      deadline: { lt: now },
    },
    select: { id: true, studentId: true },
  });

  let autoSubmitted = 0;
  for (const att of overdue) {
    await submitAttempt({
      studentUserId: att.studentId,
      attemptId: att.id,
      isAutoSubmit: true,
      reason: "AUTHORITATIVE_DEADLINE_EXPIRED",
      nowOverrideForTest: now,
    });
    autoSubmitted++;
  }
  return { checkedAt: now.toISOString(), autoSubmitted };
}

export async function recordSessionEvent(params: {
  studentUserId: string;
  attemptId: string;
  eventType: string;
  clientTimestamp?: Date;
  metadata?: Record<string, string | number | boolean | null>;
}) {
  if (!ALLOWED_SESSION_EVENTS.has(params.eventType)) {
    throw new AttemptError(
      422,
      "UNSUPPORTED_SESSION_EVENT",
      `Unsupported integrity event type: ${params.eventType}`
    );
  }

  const attempt = await prisma.examAttempt.findUnique({
    where: { id: params.attemptId },
    select: { id: true, studentId: true, attemptStatus: true },
  });
  if (!attempt) {
    throw new AttemptError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
  }
  if (attempt.studentId !== params.studentUserId) {
    throw new AttemptError(403, "FORBIDDEN", "Cannot log events for another student's attempt");
  }

  // Rate limit: max 30 events in the last 60 seconds
  const oneMinAgo = new Date(Date.now() - 60_000);
  const recentCount = await prisma.examSessionEvent.count({
    where: {
      attemptId: attempt.id,
      serverReceivedAt: { gte: oneMinAgo },
    },
  });
  if (recentCount >= 30) {
    throw new AttemptError(
      429,
      "INTEGRITY_EVENT_RATE_LIMIT",
      "Too many session events submitted"
    );
  }

  return prisma.examSessionEvent.create({
    data: {
      attemptId: attempt.id,
      eventType: params.eventType,
      clientTimestamp: params.clientTimestamp ?? null,
      metadata: params.metadata ?? undefined,
      reviewStatus: "UNREVIEWED",
    },
  });
}
