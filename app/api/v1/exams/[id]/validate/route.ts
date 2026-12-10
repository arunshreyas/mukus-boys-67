import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import { assertValidExamTransition } from "@/services/exams/lifecycle";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("exams:configure");
    const { id } = await context.params;

    const exam = await prisma.exam.findUnique({ where: { id } });
    if (!exam) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    if (exam.status !== "GENERATED" && exam.status !== "VALIDATED") {
      assertValidExamTransition(exam.status, "VALIDATED");
    }

    const report = await validateExamPaperBatchIndependently(id);

    if (report.passed && exam.status === "GENERATED") {
      await prisma.exam.update({
        where: { id },
        data: { status: "VALIDATED" },
      });
    }

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "EXAM_VALIDATE_BATCH",
      resourceType: "Exam",
      resourceId: id,
      outcome: report.passed ? "ALLOWED" : "DENIED",
      reasonCode: report.passed ? "VALIDATED" : report.failures[0] ?? "VALIDATION_FAILED",
    });

    return NextResponse.json(report, { status: report.passed ? 200 : 422 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
