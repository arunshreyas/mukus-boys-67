import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError, questionQuerySchema } from "@/lib/validation/api";

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  let actor;
  try {
    actor = await requirePermission("questions:list_meta");
  } catch (err) {
    return handleApiError(err, requestId);
  }

  const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
  const parsed = questionQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return apiError(422, "INVALID_QUERY", parsed.error.issues[0]?.message ?? "Invalid query", requestId);
  }

  const { page, pageSize, topicCode, chapter, format, search } = parsed.data;

  const where: Record<string, unknown> = {};
  if (actor.role === "SETTER") {
    where.setterId = actor.id;
  }
  if (topicCode) {
    where.topic = { code: topicCode };
  }
  if (chapter) {
    where.originalChapter = chapter;
  }
  if (format) {
    where.contentFormats = { has: format };
  }
  if (search) {
    where.OR = [
      { sourceId: { contains: search, mode: "insensitive" } },
      { originalChapter: { contains: search, mode: "insensitive" } },
      { subject: { contains: search, mode: "insensitive" } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.question.count({ where }),
    prisma.question.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: [{ topic: { code: "asc" } }, { createdAt: "desc" }],
      select: {
        id: true,
        sourceId: true,
        subject: true,
        originalChapter: true,
        originalExam: true,
        difficulty: true,
        difficultyProvenance: true,
        contentFormats: true,
        validationStatus: true,
        version: true,
        topic: { select: { code: true, name: true } },
        setter: { select: { name: true } },
      },
    }),
  ]);

  return NextResponse.json({
    page,
    pageSize,
    total,
    items: items.map((q) => ({
      id: q.id,
      sourceId: q.sourceId,
      subject: q.subject,
      originalChapter: q.originalChapter,
      originalExam: q.originalExam,
      topicCode: q.topic.code,
      topicName: q.topic.name,
      setterName: q.setter.name,
      difficulty: q.difficulty,
      difficultyProvenance: q.difficultyProvenance,
      contentFormats: q.contentFormats,
      validationStatus: q.validationStatus,
      version: q.version,
    })),
  });
}
