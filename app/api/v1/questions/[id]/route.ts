import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requireResourceAccess } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import {
  AuthorQuestionSchema,
  buildEncryptedAuthorQuestion,
} from "@/services/ingestion/question-authoring";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id } = await context.params;

  try {
    const existing = await prisma.question.findUnique({
      where: { id },
      include: {
        paperQuestions: {
          take: 1,
          include: {
            paper: {
              select: {
                exam: { select: { status: true } },
              },
            },
          },
        },
      },
    });
    if (!existing) {
      return apiError(404, "NOT_FOUND", "Question not found", requestId);
    }

    const usedInFrozenExam = existing.paperQuestions.some((pq) =>
      ["FROZEN", "ENCRYPTED", "DISTRIBUTED", "RELEASED", "IN_PROGRESS", "CLOSED"].includes(
        pq.paper.exam.status
      )
    );
    const isFrozen = existing.validationStatus === "FROZEN" || usedInFrozenExam;

    const actor = await requireResourceAccess("QUESTION", {
      ownerId: existing.setterId,
      mutate: true,
      isFrozen,
    });

    const body = await req.json().catch(() => null);
    const parsed = AuthorQuestionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid question update payload",
        requestId
      );
    }

    const topic = await prisma.topic.findUnique({
      where: { code: parsed.data.topicCode },
    });
    if (!topic) {
      return apiError(404, "TOPIC_NOT_FOUND", `Topic ${parsed.data.topicCode} not found`, requestId);
    }

    const nextVersion = existing.version + 1;
    let encrypted;
    try {
      encrypted = buildEncryptedAuthorQuestion(parsed.data, nextVersion);
    } catch (e) {
      if (e instanceof Error && e.message === "DUPLICATE_OPTIONS") {
        return apiError(422, "DUPLICATE_OPTIONS", "All 4 options must be distinct", requestId);
      }
      throw e;
    }

    const updated = await prisma.question.update({
      where: { id },
      data: {
        topicId: topic.id,
        subject: parsed.data.subject,
        originalChapter: parsed.data.originalChapter,
        difficulty: parsed.data.difficulty,
        contentFingerprint: encrypted.contentFingerprint,
        encryptedContent: encrypted.encryptedContent as unknown as object,
        encryptedAnswerKey: encrypted.encryptedAnswerKey as unknown as object,
        version: nextVersion,
      },
      select: {
        id: true,
        topicId: true,
        subject: true,
        originalChapter: true,
        difficulty: true,
        version: true,
        validationStatus: true,
      },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "SETTER_UPDATE_QUESTION",
      resourceType: "Question",
      resourceId: updated.id,
      outcome: "ALLOWED",
      metadata: { newVersion: nextVersion },
    });

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });

    return NextResponse.json({ question: updated, requestId });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
    });
    return handleApiError(err, requestId);
  }
}
