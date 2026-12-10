import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AttemptError,
  saveStudentAnswer,
} from "@/services/attempts/attempt-engine";

const SaveAnswerSchema = z.object({
  selectedOption: z.string().max(32),
  markedForReview: z.boolean().optional(),
  expectedRevision: z.number().int().min(0).optional(),
});

export async function PUT(
  req: Request,
  context: { params: Promise<{ attemptId: string; questionId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { attemptId, questionId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = SaveAnswerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const saved = await saveStudentAnswer({
      studentUserId: actor.id,
      attemptId,
      questionId,
      selectedOption: parsed.data.selectedOption,
      markedForReview: parsed.data.markedForReview,
      expectedRevision: parsed.data.expectedRevision,
      requestId,
    });
    return NextResponse.json({ answer: saved, requestId });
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
