import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  PublicationError,
  publishExamResults,
} from "@/services/evaluation/publication";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("ADMIN");
    const { id: examId } = await context.params;
    const result = await publishExamResults({
      examId,
      actorId: actor.id,
      requestId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (err) {
    if (err instanceof PublicationError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
