import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import {
  apiError,
  generateExamSchema,
  handleApiError,
} from "@/lib/validation/api";
import { executeExamGeneration } from "@/services/paper-generation/orchestrator";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("exams:configure");
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = generateExamSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const exam = await prisma.exam.findUnique({ where: { id } });
    if (!exam) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    const result = await executeExamGeneration({
      examId: id,
      actorId: actor.id,
      actorRole: actor.role,
      seed: parsed.data.seed,
      requestId,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
