import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requireResourceAccess } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import {
  decryptAnswerKey,
  decryptQuestionContent,
} from "@/services/crypto/question-cipher";
import type { EncryptedEnvelope } from "@/services/ingestion/types";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id } = await context.params;

  const question = await prisma.question.findUnique({
    where: { id },
    include: { topic: { select: { code: true, name: true } } },
  });

  if (!question) {
    return apiError(404, "NOT_FOUND", "Question not found", requestId);
  }

  let actor;
  try {
    actor = await requireResourceAccess("QUESTION", {
      ownerId: question.setterId,
      mutate: false,
      isFrozen: question.validationStatus === "FROZEN",
    });
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "QUESTION_PREVIEW",
      resourceType: "Question",
      resourceId: question.id,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 403,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }

  let contentPayload;
  let answerKey;
  const includeAnswerKey = actor.role === "SETTER";
  try {
    contentPayload = decryptQuestionContent(
      question.encryptedContent as unknown as EncryptedEnvelope,
      question.contentFingerprint,
      question.version
    );
    answerKey = includeAnswerKey
      ? decryptAnswerKey(
          question.encryptedAnswerKey as unknown as EncryptedEnvelope,
          question.contentFingerprint,
          question.version
        )
      : undefined;
  } catch {
    await telemetry.log({
      statusCode: 409,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "DENIED",
      reasonCode: "QUESTION_KEY_MISMATCH",
    });
    return apiError(
      409,
      "QUESTION_KEY_MISMATCH",
      "Question payload cannot be decrypted with active QUESTION_ENCRYPTION_KEY (likely encrypted under a prior environment key).",
      requestId
    );
  }

  await recordAuditEvent({
    requestId,
    actorId: actor.id,
    actorRole: actor.role,
    action: "QUESTION_PREVIEW",
    resourceType: "Question",
    resourceId: question.id,
    outcome: "ALLOWED",
    reasonCode: includeAnswerKey ? "WITH_ANSWER_KEY" : "ANSWER_KEY_ISOLATED",
  });

  await telemetry.log({
    statusCode: 200,
    actorId: actor.id,
    actorRole: actor.role,
    outcome: "ALLOWED",
  });

  return NextResponse.json({
    id: question.id,
    sourceId: question.sourceId,
    subject: question.subject,
    originalChapter: question.originalChapter,
    originalExam: question.originalExam,
    topicCode: question.topic.code,
    topicName: question.topic.name,
    difficulty: question.difficulty,
    blocks: contentPayload.blocks,
    options: contentPayload.options,
    ...(answerKey ? { correctOptionId: answerKey.correctOptionId } : {}),
  });
}
