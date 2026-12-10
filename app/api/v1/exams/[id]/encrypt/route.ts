import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import { LifecycleError } from "@/services/exams/lifecycle";
import {
  encryptExamPapers,
  PackageCryptoError,
} from "@/services/crypto/paper-package";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "TRUSTEE") {
      await telemetry.log({
        statusCode: 403,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "FORBIDDEN",
        examId,
      });
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only TRUSTEE can initiate encryption", requestId } },
        { status: 403 }
      );
    }
    const result = await encryptExamPapers({
      examId,
      actorId: actor.id,
      requestId,
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (error) {
    await telemetry.log({
      statusCode:
        error instanceof AuthError ||
        error instanceof LifecycleError ||
        error instanceof PackageCryptoError
          ? error.status
          : 500,
      outcome: "DENIED",
      reasonCode: error instanceof Error ? error.message : "ERROR",
      examId,
    });
    if (
      error instanceof AuthError ||
      error instanceof LifecycleError ||
      error instanceof PackageCryptoError
    ) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Encryption failed", requestId } },
      { status: 500 }
    );
  }
}
