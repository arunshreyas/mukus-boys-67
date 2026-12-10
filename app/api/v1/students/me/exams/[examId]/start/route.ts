import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AttemptError,
  startOrResumeAttempt,
} from "@/services/attempts/attempt-engine";
import { WaitingRoomError } from "@/services/attempts/waiting-room";

export async function POST(
  req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { examId } = await context.params;
  try {
    const actor = await requireRole("STUDENT");
    const attempt = await startOrResumeAttempt({
      studentUserId: actor.id,
      examId,
      requestId,
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });
    return NextResponse.json({ attempt, requestId });
  } catch (err) {
    await telemetry.log({
      statusCode:
        err instanceof AttemptError || err instanceof WaitingRoomError
          ? err.status
          : err && typeof err === "object" && "status" in err
          ? Number(err.status)
          : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
      examId,
    });
    if (err instanceof AttemptError || err instanceof WaitingRoomError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
