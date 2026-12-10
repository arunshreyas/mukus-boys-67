import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AttemptError,
  startOrResumeAttempt,
} from "@/services/attempts/attempt-engine";
import { WaitingRoomError } from "@/services/attempts/waiting-room";

export async function POST(
  _req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { examId } = await context.params;
    const attempt = await startOrResumeAttempt({
      studentUserId: actor.id,
      examId,
      requestId,
    });
    return NextResponse.json({ attempt, requestId });
  } catch (err) {
    if (err instanceof AttemptError || err instanceof WaitingRoomError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
