import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/auth-service";
import { apiError, handleApiError, scheduleExamSchema } from "@/lib/validation/api";
import { scheduleExamGeneration } from "@/services/scheduler/generation-scheduler";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("exams:configure");
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = scheduleExamSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const result = await scheduleExamGeneration({
      examId: id,
      scheduledFor: parsed.data.scheduledFor,
      seed: parsed.data.seed,
      actorId: actor.id,
      actorRole: actor.role,
      requestId,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
