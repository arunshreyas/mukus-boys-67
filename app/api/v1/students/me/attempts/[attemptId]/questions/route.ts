import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AttemptError,
  getAuthorizedAttemptQuestions,
} from "@/services/attempts/attempt-engine";

export async function GET(
  _req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { attemptId } = await context.params;
    const payload = await getAuthorizedAttemptQuestions({
      studentUserId: actor.id,
      attemptId,
    });
    return NextResponse.json(
      { ...payload, requestId },
      { headers: { "Cache-Control": "no-store, private" } }
    );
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
