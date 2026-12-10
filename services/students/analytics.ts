import { prisma } from "@/lib/db/prisma";

export class AnalyticsError extends Error {
  readonly status: 403 | 404;
  readonly code: string;

  constructor(status: 403 | 404, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function listPublishedStudentResults(studentUserId: string) {
  return prisma.examResult.findMany({
    where: {
      studentId: studentUserId,
      publicationStatus: "PUBLISHED",
      publishedAt: { not: null },
    },
    orderBy: { publishedAt: "desc" },
    select: {
      id: true,
      examId: true,
      score: true,
      maxScore: true,
      percentage: true,
      correctCount: true,
      incorrectCount: true,
      unansweredCount: true,
      evaluationSource: true,
      publishedAt: true,
      exam: {
        select: { id: true, name: true, startTime: true, deliveryMode: true },
      },
      enrollment: {
        select: {
          deliveryMode: true,
          centre: { select: { code: true, name: true } },
        },
      },
    },
  });
}

export async function getPublishedStudentResultDetail(
  studentUserId: string,
  resultId: string
) {
  const result = await prisma.examResult.findUnique({
    where: { id: resultId },
    include: {
      exam: {
        select: { id: true, name: true, startTime: true, durationMinutes: true },
      },
      topicPerformances: {
        include: {
          topic: { select: { code: true, name: true } },
        },
      },
    },
  });

  if (!result) {
    throw new AnalyticsError(404, "RESULT_NOT_FOUND", "Result not found");
  }
  if (result.studentId !== studentUserId) {
    throw new AnalyticsError(
      403,
      "FORBIDDEN",
      "Cannot access another student's result"
    );
  }
  if (result.publicationStatus !== "PUBLISHED" || !result.publishedAt) {
    throw new AnalyticsError(
      403,
      "RESULT_NOT_PUBLISHED",
      "This examination result has not been published yet"
    );
  }

  return result;
}

export async function getStudentAnalyticsOverview(studentUserId: string) {
  const results = await listPublishedStudentResults(studentUserId);
  if (results.length === 0) {
    return {
      completedExaminations: 0,
      averagePercentage: null,
      highestPercentage: null,
      mostRecentScore: null,
      overallAccuracyPercentage: null,
      emptyState: true,
    };
  }

  const percentages = results.map((r) =>
    r.percentage !== null
      ? r.percentage
      : Number(((r.score / r.maxScore) * 100).toFixed(2))
  );
  const avgPct = Number(
    (percentages.reduce((a, b) => a + b, 0) / percentages.length).toFixed(2)
  );
  const highestPct = Math.max(...percentages);

  let totalAttempted = 0;
  let totalCorrect = 0;
  for (const r of results) {
    if (r.correctCount !== null && r.incorrectCount !== null) {
      totalCorrect += r.correctCount;
      totalAttempted += r.correctCount + r.incorrectCount;
    }
  }

  return {
    completedExaminations: results.length,
    averagePercentage: avgPct,
    highestPercentage: highestPct,
    mostRecentScore: {
      examId: results[0].examId,
      examName: results[0].exam.name,
      score: results[0].score,
      maxScore: results[0].maxScore,
      percentage: percentages[0],
    },
    overallAccuracyPercentage:
      totalAttempted > 0
        ? Number(((totalCorrect / totalAttempted) * 100).toFixed(2))
        : null,
    emptyState: false,
  };
}

export async function getStudentTopicAnalytics(studentUserId: string) {
  const rows = await prisma.topicPerformance.findMany({
    where: {
      result: {
        studentId: studentUserId,
        publicationStatus: "PUBLISHED",
        publishedAt: { not: null },
      },
    },
    include: {
      topic: { select: { code: true, name: true } },
    },
  });

  if (rows.length === 0) {
    return {
      available: false,
      reason:
        "No published question-level topic analytics available (either no published digital results or total-only physical results).",
      topics: [],
      strongerTopics: [],
      weakerTopics: [],
    };
  }

  const agg = new Map<
    string,
    {
      topicCode: string;
      topicName: string;
      score: number;
      maxScore: number;
      correctAnswers: number;
      incorrectAnswers: number;
      unansweredQuestions: number;
    }
  >();

  for (const row of rows) {
    const existing = agg.get(row.topic.code) ?? {
      topicCode: row.topic.code,
      topicName: row.topic.name,
      score: 0,
      maxScore: 0,
      correctAnswers: 0,
      incorrectAnswers: 0,
      unansweredQuestions: 0,
    };
    existing.score += row.score;
    existing.maxScore += row.maxScore;
    existing.correctAnswers += row.correctAnswers;
    existing.incorrectAnswers += row.incorrectAnswers;
    existing.unansweredQuestions += row.unansweredQuestions;
    agg.set(row.topic.code, existing);
  }

  const topics = Array.from(agg.values())
    .map((t) => ({
      ...t,
      percentage:
        t.maxScore > 0 ? Number(((t.score / t.maxScore) * 100).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.percentage - a.percentage);

  return {
    available: true,
    topics,
    strongerTopics: topics.slice(0, 3),
    weakerTopics: [...topics].reverse().slice(0, 3),
  };
}
