import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { decryptAnswerKey } from "@/services/crypto/question-cipher";
import type { EncryptedEnvelope } from "@/services/ingestion/types";

export class EvaluationError extends Error {
  readonly status: 404 | 409 | 422;
  readonly code: string;

  constructor(status: 404 | 409 | 422, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Pure scoring helper (1 mark per correct answer, 0 incorrect/unanswered).
 */
export function scoreAnswersDeterministic(
  items: Array<{
    questionId: string;
    topicId: string;
    correctOptionId: string;
    selectedOption: string | null;
  }>
) {
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  const byTopic = new Map<
    string,
    {
      topicId: string;
      questionsAttempted: number;
      correctAnswers: number;
      incorrectAnswers: number;
      unansweredQuestions: number;
      score: number;
      maxScore: number;
    }
  >();

  for (const item of items) {
    let t = byTopic.get(item.topicId);
    if (!t) {
      t = {
        topicId: item.topicId,
        questionsAttempted: 0,
        correctAnswers: 0,
        incorrectAnswers: 0,
        unansweredQuestions: 0,
        score: 0,
        maxScore: 0,
      };
      byTopic.set(item.topicId, t);
    }
    t.maxScore += 1;

    if (!item.selectedOption || item.selectedOption === "") {
      unansweredCount += 1;
      t.unansweredQuestions += 1;
    } else if (item.selectedOption === item.correctOptionId) {
      correctCount += 1;
      t.questionsAttempted += 1;
      t.correctAnswers += 1;
      t.score += 1;
    } else {
      incorrectCount += 1;
      t.questionsAttempted += 1;
      t.incorrectAnswers += 1;
    }
  }

  const maxScore = items.length;
  const score = correctCount;
  const percentage =
    maxScore > 0 ? Number(((score / maxScore) * 100).toFixed(2)) : 0;

  return {
    score,
    maxScore,
    correctCount,
    incorrectCount,
    unansweredCount,
    percentage,
    topicBreakdown: Array.from(byTopic.values()),
  };
}

async function scorePaperAnswersFromDb(
  paperId: string,
  ansByQ: Map<string, string>
) {
  const paperQuestions = await prisma.paperQuestion.findMany({
    where: { paperId },
    orderBy: { position: "asc" },
    include: {
      question: {
        select: {
          id: true,
          topicId: true,
          version: true,
          contentFingerprint: true,
          encryptedAnswerKey: true,
        },
      },
    },
  });

  const scoringItems = paperQuestions.map((pq) => {
    const q = pq.question;
    const keyPayload = decryptAnswerKey(
      q.encryptedAnswerKey as unknown as EncryptedEnvelope,
      q.contentFingerprint,
      q.version
    );
    return {
      questionId: q.id,
      topicId: q.topicId,
      correctOptionId: keyPayload.correctOptionId,
      selectedOption: ansByQ.get(q.id) ?? null,
    };
  });

  return scoreAnswersDeterministic(scoringItems);
}

/**
 * Idempotent server-side evaluation for a submitted digital attempt.
 * Never exposes marking keys to the client; never auto-publishes results.
 */
export async function evaluateDigitalAttempt(params: {
  attemptId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const existing = await prisma.examResult.findUnique({
    where: { attemptId: params.attemptId },
    include: { topicPerformances: true },
  });
  if (existing) {
    return existing;
  }

  const attempt = await prisma.examAttempt.findUnique({
    where: { id: params.attemptId },
    include: {
      answers: {
        select: { questionId: true, selectedOption: true },
      },
    },
  });
  if (!attempt) {
    throw new EvaluationError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
  }
  if (!attempt.paperId) {
    throw new EvaluationError(
      409,
      "PAPER_NOT_ASSIGNED",
      "Attempt has no assigned paper"
    );
  }
  if (
    attempt.attemptStatus !== "SUBMITTED" &&
    attempt.attemptStatus !== "AUTO_SUBMITTED" &&
    attempt.attemptStatus !== "EVALUATED"
  ) {
    throw new EvaluationError(
      409,
      "ATTEMPT_NOT_SUBMITTED",
      `Attempt must be submitted before evaluation (status: ${attempt.attemptStatus})`
    );
  }

  const ansByQ = new Map(
    attempt.answers.map((a) => [a.questionId, a.selectedOption])
  );
  const scored = await scorePaperAnswersFromDb(attempt.paperId, ansByQ);

  const created = await prisma.$transaction(async (tx) => {
    const res = await tx.examResult.create({
      data: {
        attemptId: attempt.id,
        enrollmentId: attempt.enrollmentId,
        studentId: attempt.studentId,
        examId: attempt.examId,
        paperId: attempt.paperId,
        score: scored.score,
        maxScore: scored.maxScore,
        correctCount: scored.correctCount,
        incorrectCount: scored.incorrectCount,
        unansweredCount: scored.unansweredCount,
        percentage: scored.percentage,
        evaluationSource: "DIGITAL_AUTO",
        publicationStatus: "EVALUATED",
        evaluatedAt: new Date(),
      },
    });

    if (scored.topicBreakdown.length > 0) {
      await tx.topicPerformance.createMany({
        data: scored.topicBreakdown.map((t) => ({
          resultId: res.id,
          topicId: t.topicId,
          questionsAttempted: t.questionsAttempted,
          correctAnswers: t.correctAnswers,
          incorrectAnswers: t.incorrectAnswers,
          unansweredQuestions: t.unansweredQuestions,
          score: t.score,
          maxScore: t.maxScore,
        })),
      });
    }

    await tx.examAttempt.update({
      where: { id: attempt.id },
      data: { attemptStatus: "EVALUATED", status: "EVALUATED" },
    });

    return res;
  });

  await recordAuditEvent({
    requestId,
    actorId: attempt.studentId,
    action: "DIGITAL_ATTEMPT_EVALUATED",
    resourceType: "ExamResult",
    resourceId: created.id,
    outcome: "ALLOWED",
    metadata: {
      examId: attempt.examId,
      maxScore: scored.maxScore,
    },
  });

  return created;
}

/**
 * Idempotent central server-side evaluation for centre-based CandidateAttempt submissions
 * (handles both live online workstations and synced local-LAN centre submissions).
 */
export async function evaluateCandidateAttempt(params: {
  attemptId: string;
  actorId?: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const existing = await prisma.candidateResult.findUnique({
    where: { attemptId: params.attemptId },
    include: { topicPerformances: true },
  });
  if (existing) {
    return existing;
  }

  const attempt = await prisma.candidateAttempt.findUnique({
    where: { id: params.attemptId },
    include: {
      answers: { select: { questionId: true, selectedOption: true } },
    },
  });
  if (!attempt) {
    throw new EvaluationError(404, "ATTEMPT_NOT_FOUND", "Candidate attempt not found");
  }
  if (!attempt.paperId) {
    throw new EvaluationError(409, "PAPER_NOT_ASSIGNED", "Candidate attempt has no assigned paper");
  }
  if (attempt.syncStatus === "CONFLICT_FLAGGED") {
    throw new EvaluationError(
      409,
      "ATTEMPT_CONFLICT_FLAGGED",
      "Cannot auto-evaluate conflicting submission before investigator/trustee review"
    );
  }
  if (
    attempt.attemptStatus !== "SUBMITTED" &&
    attempt.attemptStatus !== "AUTO_SUBMITTED" &&
    attempt.attemptStatus !== "EVALUATED"
  ) {
    throw new EvaluationError(
      409,
      "ATTEMPT_NOT_SUBMITTED",
      `Candidate attempt must be submitted before evaluation (status: ${attempt.attemptStatus})`
    );
  }

  const ansByQ = new Map(attempt.answers.map((a) => [a.questionId, a.selectedOption]));
  const scored = await scorePaperAnswersFromDb(attempt.paperId, ansByQ);

  const created = await prisma.$transaction(async (tx) => {
    const res = await tx.candidateResult.create({
      data: {
        attemptId: attempt.id,
        candidateId: attempt.candidateId,
        examId: attempt.examId,
        centreId: attempt.centreId,
        paperId: attempt.paperId,
        score: scored.score,
        maxScore: scored.maxScore,
        correctCount: scored.correctCount,
        incorrectCount: scored.incorrectCount,
        unansweredCount: scored.unansweredCount,
        percentage: scored.percentage,
        publicationStatus: "EVALUATED",
        evaluatedAt: new Date(),
      },
    });

    if (scored.topicBreakdown.length > 0) {
      await tx.candidateTopicPerformance.createMany({
        data: scored.topicBreakdown.map((t) => ({
          resultId: res.id,
          topicId: t.topicId,
          questionsAttempted: t.questionsAttempted,
          correctAnswers: t.correctAnswers,
          incorrectAnswers: t.incorrectAnswers,
          unansweredQuestions: t.unansweredQuestions,
          score: t.score,
          maxScore: t.maxScore,
        })),
      });
    }

    await tx.candidateAttempt.update({
      where: { id: attempt.id },
      data: { attemptStatus: "EVALUATED" },
    });

    return res;
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId ?? attempt.candidateId,
    action: "CANDIDATE_ATTEMPT_EVALUATED",
    resourceType: "CandidateResult",
    resourceId: created.id,
    outcome: "ALLOWED",
    metadata: {
      examId: attempt.examId,
      centreId: attempt.centreId,
      originChannel: attempt.originChannel,
      maxScore: scored.maxScore,
    },
  });

  return created;
}
