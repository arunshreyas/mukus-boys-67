import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole, requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, createExamSchema, handleApiError } from "@/lib/validation/api";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole([
      "ADMIN",
      "TRUSTEE",
      "CENTRE_OPERATOR",
      "INVESTIGATOR",
    ]);

    const exams = await prisma.exam.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        description: true,
        startTime: true,
        endTime: true,
        releaseTime: true,
        status: true,
        questionCount: true,
        questionsPerTopic: true,
        maxQuestionsPerSetter: true,
        fairnessThreshold: true,
        requiredTrusteeApprovals: true,
        frozenAt: true,
        createdAt: true,
      },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "LIST_EXAMS",
      resourceType: "Exam",
      outcome: "ALLOWED",
    });

    return NextResponse.json({ items: exams });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("exams:configure");
    const body = await req.json().catch(() => null);
    const parsed = createExamSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid exam payload", requestId);
    }

    const { releaseTime, startTime, endTime } = parsed.data;
    if (!(releaseTime <= startTime && startTime < endTime)) {
      return apiError(
        422,
        "INVALID_EXAM_SCHEDULE",
        "Exam must satisfy releaseTime <= startTime < endTime",
        requestId
      );
    }

    const exam = await prisma.exam.create({
      data: {
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        releaseTime,
        startTime,
        endTime,
        fairnessThreshold: parsed.data.fairnessThreshold,
        requiredTrusteeApprovals: parsed.data.requiredTrusteeApprovals,
        createdBy: actor.id,
        status: "DRAFT",
      },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "CREATE_EXAM",
      resourceType: "Exam",
      resourceId: exam.id,
      outcome: "ALLOWED",
    });

    return NextResponse.json(exam, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
