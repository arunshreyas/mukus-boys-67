import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AttemptError,
  submitAttempt,
} from "@/services/attempts/attempt-engine";

export async function POST(
  req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { attemptId } = await context.params;
  try {
    const actor = await requireRole("STUDENT");
    const receipt = await submitAttempt({
      studentUserId: actor.id,
      attemptId,
      requestId,
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });
    return NextResponse.json({ receipt, requestId });
  } catch (err) {
    await telemetry.log({
      statusCode:
        err instanceof AttemptError
          ? err.status
          : err && typeof err === "object" && "status" in err
          ? Number(err.status)
          : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
    });
    if (err instanceof AttemptError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
