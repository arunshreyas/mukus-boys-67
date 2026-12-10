import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError, questionQuerySchema } from "@/lib/validation/api";
import {
  encryptAnswerKey,
  encryptQuestionContent,
} from "@/services/crypto/question-cipher";

const CreateQuestionSchema = z.object({
  topicCode: z.string().min(2),
  subject: z.string().min(2).max(64).default("Biology"),
  originalChapter: z.string().min(2).max(120),
  promptText: z.string().min(10).max(4000),
  options: z.array(z.string().min(1).max(1000)).length(4),
  correctOptionIndex: z.number().int().min(0).max(3),
  difficulty: z.number().finite().min(-3).max(3).default(0),
});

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

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("questions:manage_own");
    const body = await req.json().catch(() => null);
    const parsed = CreateQuestionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid question payload",
        requestId
      );
    }

    const optionBodiesNorm = new Set(
      parsed.data.options.map((o) => o.trim().toLowerCase())
    );
    if (optionBodiesNorm.size !== 4) {
      return apiError(422, "DUPLICATE_OPTIONS", "All 4 options must be distinct", requestId);
    }

    const topic = await prisma.topic.findUnique({
      where: { code: parsed.data.topicCode },
    });
    if (!topic) {
      return apiError(404, "TOPIC_NOT_FOUND", `Topic ${parsed.data.topicCode} not found`, requestId);
    }

    const optionIds = ["A", "B", "C", "D"] as const;
    const correctOptionId = optionIds[parsed.data.correctOptionIndex];
    const normStr = [
      parsed.data.promptText.trim().toLowerCase(),
      ...parsed.data.options.map((o) => o.trim().toLowerCase()),
    ].join("|");
    const contentFingerprint = crypto
      .createHash("sha256")
      .update(normStr, "utf8")
      .digest("hex");

    const encryptedContent = encryptQuestionContent(
      {
        blocks: [{ type: "TEXT", content: parsed.data.promptText.trim() }],
        options: parsed.data.options.map((text, idx) => ({
          id: optionIds[idx],
          blocks: [{ type: "TEXT", content: text.trim() }],
        })),
      },
      contentFingerprint,
      1
    );
    const encryptedAnswerKey = encryptAnswerKey(
      { correctOptionId },
      contentFingerprint,
      1
    );

    const batch = await prisma.importBatch.upsert({
      where: { id: "setter-authored-batch" },
      create: {
        id: "setter-authored-batch",
        sourceRepo: "SETTER_AUTHORED_UI",
        sourceRef: "setter-portal",
        seed: "manual",
        mode: "IMPORT",
        status: "COMPLETED",
      },
      update: {},
    });

    const created = await prisma.question.create({
      data: {
        sourceRepo: "SETTER_AUTHORED_UI",
        encryptedContent: encryptedContent as unknown as object,
        encryptedAnswerKey: encryptedAnswerKey as unknown as object,
        subject: parsed.data.subject,
        originalChapter: parsed.data.originalChapter,
        originalExam: "SETTER_AUTHORED",
        topicId: topic.id,
        setterId: actor.id,
        difficulty: parsed.data.difficulty,
        difficultyProvenance: "SETTER_INITIAL_ESTIMATE",
        setterProvenance: "AUTHENTICATED_SETTER",
        contentFingerprint,
        contentFormats: ["TEXT"],
        importBatchId: batch.id,
        validationStatus: "VALID",
      },
      select: {
        id: true,
        topicId: true,
        subject: true,
        originalChapter: true,
        difficulty: true,
        validationStatus: true,
        createdAt: true,
      },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "SETTER_CREATE_QUESTION",
      resourceType: "Question",
      resourceId: created.id,
      outcome: "ALLOWED",
    });

    return NextResponse.json({ question: created, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
