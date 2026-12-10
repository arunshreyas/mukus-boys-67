import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError, questionQuerySchema } from "@/lib/validation/api";
import {
  AuthorQuestionSchema,
  buildEncryptedAuthorQuestion,
} from "@/services/ingestion/question-authoring";

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);

  let actor;
  try {
    actor = await requirePermission("questions:list_meta");
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 403,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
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

  await telemetry.log({
    statusCode: 200,
    actorId: actor.id,
    actorRole: actor.role,
    outcome: "ALLOWED",
  });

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
  const telemetry = startRequestTelemetry(req, requestId);

  try {
    const actor = await requirePermission("questions:manage_own");
    const body = await req.json().catch(() => null);
    const parsed = AuthorQuestionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid question payload",
        requestId
      );
    }

    const topic = await prisma.topic.findUnique({
      where: { code: parsed.data.topicCode },
    });
    if (!topic) {
      return apiError(404, "TOPIC_NOT_FOUND", `Topic ${parsed.data.topicCode} not found`, requestId);
    }

    let encrypted;
    try {
      encrypted = buildEncryptedAuthorQuestion(parsed.data, 1);
    } catch (e) {
      if (e instanceof Error && e.message === "DUPLICATE_OPTIONS") {
        return apiError(422, "DUPLICATE_OPTIONS", "All 4 options must be distinct", requestId);
      }
      throw e;
    }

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
        encryptedContent: encrypted.encryptedContent as unknown as object,
        encryptedAnswerKey: encrypted.encryptedAnswerKey as unknown as object,
        subject: parsed.data.subject,
        originalChapter: parsed.data.originalChapter,
        originalExam: "SETTER_AUTHORED",
        topicId: topic.id,
        setterId: actor.id,
        difficulty: parsed.data.difficulty,
        difficultyProvenance: "SETTER_INITIAL_ESTIMATE",
        setterProvenance: "AUTHENTICATED_SETTER",
        contentFingerprint: encrypted.contentFingerprint,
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

    await telemetry.log({
      statusCode: 201,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });

    return NextResponse.json({ question: created, requestId }, { status: 201 });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
    });
    return handleApiError(err, requestId);
  }
}
