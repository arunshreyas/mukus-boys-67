import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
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
  const telemetry = startRequestTelemetry(req, requestId);
  const { id } = await context.params;
  try {
    const actor = await requirePermission("exams:configure");
    const body = await req.json().catch(() => ({}));
    const parsed = generateExamSchema.safeParse(body);
    if (!parsed.success) {
      await telemetry.log({
        statusCode: 422,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "VALIDATION_ERROR",
        examId: id,
      });
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const exam = await prisma.exam.findUnique({ where: { id } });
    if (!exam) {
      await telemetry.log({
        statusCode: 404,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "NOT_FOUND",
        examId: id,
      });
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    const result = await executeExamGeneration({
      examId: id,
      actorId: actor.id,
      actorRole: actor.role,
      seed: parsed.data.seed,
      requestId,
    });

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId: id,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
      examId: id,
    });
    return handleApiError(err, requestId);
  }
}
