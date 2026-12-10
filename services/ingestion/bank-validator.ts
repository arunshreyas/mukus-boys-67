import { prisma } from "@/lib/db/prisma";
import {
  decryptAnswerKey,
  decryptQuestionContent,
} from "@/services/crypto/question-cipher";
import {
  SYNTHETIC_SETTER_COUNT,
  TARGET_QUESTIONS_PER_SETTER,
  TARGET_TOTAL_QUESTIONS,
} from "@/services/ingestion/setter-assigner";
import type { EncryptedEnvelope } from "@/services/ingestion/types";
import {
  runPaperGenerationFeasibility,
  type FeasibilityReport,
} from "@/services/paper-generation/feasibility";

export interface BankValidationDiagnostics {
  passed: boolean;
  totalQuestions: number;
  targetQuestions: number;
  topicCount: number;
  targetTopicCount: number;
  setterCount: number;
  targetSetterCount: number;
  invalidDifficultyCount: number;
  duplicateFingerprintCount: number;
  missingAnswerKeyCount: number;
  brokenAssetCount: number;
  topicsFailing300: Array<{ code: string; name: string; count: number; shortage: number }>;
  settersFailing75: Array<{ name: string; count: number; shortage: number }>;
  feasibility?: FeasibilityReport;
  failures: string[];
}

/**
 * Programmatically validates all strict GHOST PAPER question bank constraints
 * directly against the Supabase PostgreSQL database.
 */
export async function validateQuestionBankInDatabase(): Promise<BankValidationDiagnostics> {
  const [
    totalQuestions,
    topics,
    setters,
    invalidDifficultyCount,
    duplicateGroups,
    allQuestions,
  ] = await Promise.all([
    prisma.question.count({ where: { validationStatus: { in: ["VALID", "FROZEN"] } } }),
    prisma.topic.findMany({
      orderBy: { code: "asc" },
      include: {
        _count: { select: { questions: true } },
      },
    }),
    prisma.user.findMany({
      where: { role: "SETTER" },
      orderBy: { clerkId: "asc" },
      include: {
        _count: { select: { questions: true } },
      },
    }),
    prisma.question.count({
      where: {
        OR: [{ difficulty: { lt: -5 } }, { difficulty: { gt: 5 } }],
      },
    }),
    prisma.question.groupBy({
      by: ["contentFingerprint"],
      _count: { contentFingerprint: true },
      having: { contentFingerprint: { _count: { gt: 1 } } },
    }),
    prisma.question.findMany({
      where: { validationStatus: { in: ["VALID", "FROZEN"] } },
      select: {
        id: true,
        topicId: true,
        setterId: true,
        difficulty: true,
        contentFingerprint: true,
        version: true,
        encryptedContent: true,
        encryptedAnswerKey: true,
      },
    }),
  ]);

  let missingAnswerKeyCount = 0;
  let brokenAssetCount = 0;
  for (const q of allQuestions) {
    try {
      const content = decryptQuestionContent(
        q.encryptedContent as unknown as EncryptedEnvelope,
        q.contentFingerprint,
        q.version
      );
      const ans = decryptAnswerKey(
        q.encryptedAnswerKey as unknown as EncryptedEnvelope,
        q.contentFingerprint,
        q.version
      );
      if (!ans.correctOptionId || !content.options.some((o) => o.id === ans.correctOptionId)) {
        missingAnswerKeyCount++;
      }
      const blocks = [...content.blocks, ...content.options.flatMap((o) => o.blocks)];
      for (const b of blocks) {
        if (b.type === "IMAGE" && !b.src.startsWith("asset://")) {
          brokenAssetCount++;
        }
      }
    } catch {
      missingAnswerKeyCount++;
    }
  }

  const failures: string[] = [];

  if (totalQuestions !== TARGET_TOTAL_QUESTIONS) {
    failures.push(
      `TOTAL_QUESTIONS_MISMATCH: actual=${totalQuestions}, required=${TARGET_TOTAL_QUESTIONS} (shortage=${Math.max(0, TARGET_TOTAL_QUESTIONS - totalQuestions)})`
    );
  }

  if (topics.length !== 10) {
    failures.push(`TOPIC_COUNT_MISMATCH: actual=${topics.length}, required=10`);
  }

  const topicsFailing300 = topics
    .filter((t) => t._count.questions !== 300)
    .map((t) => ({
      code: t.code,
      name: t.name,
      count: t._count.questions,
      shortage: Math.max(0, 300 - t._count.questions),
    }));

  if (topicsFailing300.length > 0) {
    failures.push(
      `TOPICS_NOT_AT_300: ${topicsFailing300.length} of ${topics.length} topics do not have 300 questions`
    );
  }

  if (setters.length !== SYNTHETIC_SETTER_COUNT) {
    failures.push(
      `SETTER_COUNT_MISMATCH: actual=${setters.length}, required=${SYNTHETIC_SETTER_COUNT}`
    );
  }

  const settersFailing75 = setters
    .filter((s) => s._count.questions !== TARGET_QUESTIONS_PER_SETTER)
    .map((s) => ({
      name: s.name,
      count: s._count.questions,
      shortage: Math.max(0, TARGET_QUESTIONS_PER_SETTER - s._count.questions),
    }));

  if (settersFailing75.length > 0) {
    failures.push(
      `SETTERS_NOT_AT_75: ${settersFailing75.length} of ${setters.length} setters do not have ${TARGET_QUESTIONS_PER_SETTER} questions`
    );
  }

  if (invalidDifficultyCount > 0) {
    failures.push(`INVALID_DIFFICULTY_COUNT: ${invalidDifficultyCount}`);
  }

  if (duplicateGroups.length > 0) {
    failures.push(`DUPLICATE_FINGERPRINTS: ${duplicateGroups.length}`);
  }
  if (missingAnswerKeyCount > 0) {
    failures.push(`MISSING_OR_INVALID_ANSWER_KEYS: ${missingAnswerKeyCount}`);
  }
  if (brokenAssetCount > 0) {
    failures.push(`BROKEN_EXTERNAL_ASSETS: ${brokenAssetCount}`);
  }

  const feasibility =
    topics.length === 10 && allQuestions.length >= 90
      ? runPaperGenerationFeasibility(
          allQuestions.map((q) => ({
            id: q.id,
            topicId: q.topicId,
            setterId: q.setterId,
            difficulty: q.difficulty,
          })),
          500
        )
      : undefined;

  return {
    passed: failures.length === 0,
    totalQuestions,
    targetQuestions: TARGET_TOTAL_QUESTIONS,
    topicCount: topics.length,
    targetTopicCount: 10,
    setterCount: setters.length,
    targetSetterCount: SYNTHETIC_SETTER_COUNT,
    invalidDifficultyCount,
    duplicateFingerprintCount: duplicateGroups.length,
    missingAnswerKeyCount,
    brokenAssetCount,
    topicsFailing300,
    settersFailing75,
    feasibility,
    failures,
  };
}
