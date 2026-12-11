import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole, requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError, updateExamSchema } from "@/lib/validation/api";
import {
  assertExamMutable,
  assertValidExamTransition,
} from "@/services/exams/lifecycle";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole([
      "TRUSTEE",
      "CENTRE_OPERATOR",
      "INVESTIGATOR",
    ]);
    const { id } = await context.params;
    const exam = await prisma.exam.findUnique({
      where: { id },
      include: {
        _count: { select: { papers: true, examCentres: true, generationRuns: true, encryptedPackages: true } },
        ...(actor.role === "TRUSTEE" ? {
          generationJobs: {
            select: { status: true, scheduledFor: true, lastError: true },
            orderBy: { createdAt: "desc" as const },
            take: 1,
          },
        } : {}),
      },
    });
    if (!exam) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_EXAM",
      resourceType: "Exam",
      resourceId: id,
      outcome: "ALLOWED",
    });

    const { generationJobs, ...details } = exam;
    return NextResponse.json({
      ...details,
      generationJobs: generationJobs?.map(({ lastError, ...job }) => ({
        ...job,
        questionBankUnreadable: lastError === "Unsupported state or unable to authenticate data" ||
          lastError?.startsWith("The worker could not decrypt the question bank.") === true,
      })),
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("exams:configure");
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = updateExamSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const existing = await prisma.exam.findUnique({ where: { id } });
    if (!existing) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    assertExamMutable(existing.status);
    if (parsed.data.status) {
      assertValidExamTransition(existing.status, parsed.data.status);
    }

    const nextRelease = parsed.data.releaseTime ?? existing.releaseTime;
    const nextStart = parsed.data.startTime ?? existing.startTime;
    const nextEnd = parsed.data.endTime ?? existing.endTime;
    if (!(nextRelease <= nextStart && nextStart < nextEnd)) {
      return apiError(
        422,
        "INVALID_EXAM_SCHEDULE",
        "Exam must satisfy releaseTime <= startTime < endTime",
        requestId
      );
    }

    const updated = await prisma.exam.update({
      where: { id },
      data: {
        ...(parsed.data.name ? { name: parsed.data.name } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        releaseTime: nextRelease,
        startTime: nextStart,
        endTime: nextEnd,
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
      },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "UPDATE_EXAM",
      resourceType: "Exam",
      resourceId: id,
      outcome: "ALLOWED",
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
