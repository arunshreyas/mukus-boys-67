import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import { assertValidExamTransition } from "@/services/exams/lifecycle";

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

    assertValidExamTransition(exam.status, "CANCELLED");

    const updated = await prisma.exam.update({
      where: { id },
      data: { status: "CANCELLED" },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "EXAM_CANCEL",
      resourceType: "Exam",
      resourceId: id,
      outcome: "ALLOWED",
      metadata: { previousStatus: exam.status },
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
