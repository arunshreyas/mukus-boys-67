import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AttemptError,
  submitAttempt,
} from "@/services/attempts/attempt-engine";

export async function POST(
  _req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { attemptId } = await context.params;
    const receipt = await submitAttempt({
      studentUserId: actor.id,
      attemptId,
      requestId,
    });
    return NextResponse.json({ receipt, requestId });
  } catch (err) {
    if (err instanceof AttemptError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
