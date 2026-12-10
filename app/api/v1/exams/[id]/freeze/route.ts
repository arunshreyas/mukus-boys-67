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

    assertValidExamTransition(exam.status, "FROZEN");

    const validation = await validateExamPaperBatchIndependently(id);
    if (!validation.passed) {
      return apiError(
        422,
        "CANNOT_FREEZE_INVALID_BATCH",
        `Independent validation failed: ${validation.failures.join("; ")}`,
        requestId
      );
    }

    const frozenAt = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      await tx.paper.updateMany({
        where: { examId: id },
        data: { status: "FROZEN" },
      });
      return tx.exam.update({
        where: { id },
        data: { status: "FROZEN", frozenAt },
      });
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "EXAM_FREEZE",
      resourceType: "Exam",
      resourceId: id,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      ...updated,
      cryptographicCommitmentStatus: "PENDING_PHASE_3_CRYPTO",
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
