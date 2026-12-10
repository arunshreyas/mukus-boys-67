import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, handleApiError } from "@/lib/validation/api";
import { saveCandidateAnswer } from "@/services/terminal/terminal-engine";

const SaveSchema = z.object({
  selectedOption: z.string().max(32),
  markedForReview: z.boolean().optional(),
  expectedRevision: z.number().int().min(0).optional(),
});

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ questionId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) {
      return apiError(401, "UNAUTHENTICATED", "Workstation Bearer session token required", requestId);
    }
    const { questionId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = SaveSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }
    const saved = await saveCandidateAnswer({
      sessionToken: auth.slice(7).trim(),
      questionId,
      ...parsed.data,
    });
    return NextResponse.json({ saved, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
