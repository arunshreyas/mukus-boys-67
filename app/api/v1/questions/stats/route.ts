import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { handleApiError } from "@/lib/validation/api";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    await requirePermission("questions:list_meta");
  } catch (err) {
    return handleApiError(err, requestId);
  }

  const [totalQuestions, topics, setters, batches, questionsMeta] = await Promise.all([
    prisma.question.count(),
    prisma.topic.findMany({
      orderBy: { code: "asc" },
      include: { _count: { select: { questions: true } } },
    }),
    prisma.user.findMany({
      where: { role: "SETTER" },
      orderBy: { email: "asc" },
      include: { _count: { select: { questions: true } } },
    }),
    prisma.importBatch.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.question.findMany({
      select: {
        subject: true,
        difficulty: true,
        contentFormats: true,
        hasHtml: true,
        hasMathML: true,
        hasImages: true,
      },
    }),
  ]);

  const subjectDistribution: Record<string, number> = {};
  const formatDistribution: Record<string, number> = {
    TEXT: 0,
    HTML: 0,
    MATHML: 0,
    IMAGE: 0,
  };
  const difficultyBuckets = [
    { label: "Very Easy (b < -1.0)", min: -Infinity, max: -1.0, count: 0 },
    { label: "Easy (-1.0 <= b < -0.3)", min: -1.0, max: -0.3, count: 0 },
    { label: "Moderate (-0.3 <= b <= 0.3)", min: -0.3, max: 0.3, count: 0 },
    { label: "Hard (0.3 < b <= 1.0)", min: 0.3, max: 1.0, count: 0 },
    { label: "Very Hard (b > 1.0)", min: 1.0, max: Infinity, count: 0 },
  ];

  for (const q of questionsMeta) {
    subjectDistribution[q.subject] = (subjectDistribution[q.subject] ?? 0) + 1;
    for (const fmt of q.contentFormats) {
      formatDistribution[fmt] = (formatDistribution[fmt] ?? 0) + 1;
    }
    const bucket = difficultyBuckets.find(
      (b) => q.difficulty >= b.min && q.difficulty <= b.max
    );
    if (bucket) bucket.count++;
  }

  return NextResponse.json({
    totalQuestions,
    targetTotal: 3000,
    subjectDistribution,
    formatDistribution,
    difficultyDistribution: difficultyBuckets.map(({ label, count }) => ({
      label,
      count,
    })),
    topicDistribution: topics.map((t) => ({
      code: t.code,
      name: t.name,
      count: t._count.questions,
      target: t.targetCount,
      shortage: Math.max(0, t.targetCount - t._count.questions),
    })),
    setterDistribution: setters.map((s) => ({
      id: s.id,
      name: s.name,
      isSynthetic: s.isSynthetic,
      count: s._count.questions,
    })),
    importBatches: batches,
  });
}
