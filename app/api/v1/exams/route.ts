import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requireAnyRole, requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { computeDefaultScheduleTargets, getPreparationLeadTimes } from "@/services/scheduler/generation-scheduler";
import { apiError, createExamSchema, handleApiError } from "@/lib/validation/api";

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  try {
    const actor = await requireAnyRole([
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
        deliveryMode: true,
        registrationOpenAt: true,
        registrationCloseAt: true,
        generationStartAt: true,
        distributionDeadline: true,
        startTime: true,
        endTime: true,
        releaseTime: true,
        durationMinutes: true,
        status: true,
        questionCount: true,
        questionsPerTopic: true,
        maxQuestionsPerSetter: true,
        fairnessThreshold: true,
        requiredTrusteeApprovals: true,
        frozenAt: true,
        createdAt: true,
        _count: {
          select: {
            papers: true,
            examCentres: true,
            encryptedPackages: true,
            paperDistributions: true,
            releaseApprovals: true,
          },
        },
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
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });

    return NextResponse.json({ items: exams, preparation: getPreparationLeadTimes() });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
    });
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

    const {
      releaseTime,
      startTime,
      reportingTime,
      instructions,
      registrationOpenAt,
      registrationCloseAt,
      generationStartAt,
      distributionDeadline,
    } = parsed.data;
    const { demoSchedule, distributionMinutes } = getPreparationLeadTimes();
    if (!demoSchedule && parsed.data.durationMinutes < 15) {
      return apiError(422, "INVALID_EXAM_DURATION", "Standard examinations require at least 15 minutes", requestId);
    }
    const endTime = new Date(startTime.getTime() + parsed.data.durationMinutes * 60_000);
    if (!(new Date() < releaseTime && releaseTime <= startTime && startTime < endTime)) {
      return apiError(
        422,
        "INVALID_EXAM_SCHEDULE",
        "Exam must satisfy now < release time ≤ start time < end time",
        requestId
      );
    }
    if (reportingTime && reportingTime > startTime) {
      return apiError(
        422,
        "INVALID_REPORTING_TIME",
        "Candidate reporting time must be earlier than or equal to startTime",
        requestId
      );
    }
    if (registrationOpenAt && registrationCloseAt && registrationOpenAt >= registrationCloseAt) {
      return apiError(422, "INVALID_REGISTRATION_WINDOW", "registrationOpenAt must precede registrationCloseAt", requestId);
    }

    const defaults = computeDefaultScheduleTargets(releaseTime);
    const genTarget = generationStartAt ?? defaults.generationStartAt;
    const distTarget = distributionDeadline ?? defaults.distributionDeadline;
    const deadlineBeforeRelease = distTarget < releaseTime ||
      (demoSchedule && !distributionDeadline && distTarget.getTime() === releaseTime.getTime());
    if (!(genTarget < distTarget && deadlineBeforeRelease)) {
      return apiError(422, "INVALID_PREPARATION_WINDOW", "Preparation must precede the distribution deadline and authorised release", requestId);
    }
    if (new Date() >= distTarget) {
      const message = distributionDeadline
        ? "Choose a distribution deadline in the future."
        : `Standard scheduling requires release more than ${distributionMinutes} minutes from now. Move the release and start times later.`;
      return apiError(422, "DISTRIBUTION_DEADLINE_PASSED", message, requestId);
    }
    const composedDescription = [
      parsed.data.description?.trim(),
      reportingTime ? `Reporting time: ${reportingTime.toISOString()}` : null,
      instructions?.trim() ? `Instructions: ${instructions.trim()}` : null,
    ]
      .filter(Boolean)
      .join("\n\n") || null;

    const { exam, assignedCentresCount, jobId } = await prisma.$transaction(async (tx) => {
      const activeCentres = await tx.centre.findMany({
        where: { status: "ACTIVE" },
        select: { id: true },
      });
      if (activeCentres.length !== 500) {
        return { assignedCentresCount: activeCentres.length };
      }
      const created = await tx.exam.create({
        data: {
          name: parsed.data.name,
          description: composedDescription,
          deliveryMode: parsed.data.deliveryMode,
          registrationOpenAt: registrationOpenAt ?? null,
          registrationCloseAt: registrationCloseAt ?? null,
          generationStartAt: genTarget,
          distributionDeadline: distTarget,
          releaseTime,
          startTime,
          endTime,
          durationMinutes: parsed.data.durationMinutes,
          fairnessThreshold: 0.5,
          requiredTrusteeApprovals: 3,
          createdBy: actor.id,
          status: "SCHEDULED",
        },
      });

      await tx.examCentre.createMany({
        data: activeCentres.map((centre) => ({
          examId: created.id,
          centreId: centre.id,
          assignmentStatus: "ASSIGNED",
        })),
      });

      const job = await tx.generationJob.create({
        data: {
          examId: created.id,
          status: "PENDING",
          scheduledFor: genTarget,
          randomSeed: crypto.randomBytes(32).toString("hex"),
          createdBy: actor.id,
        },
      });

      return { exam: created, assignedCentresCount: activeCentres.length, jobId: job.id };
    });

    if (!exam) {
      return apiError(422, "INVALID_CENTRE_COUNT", `Expected 500 active centres, found ${assignedCentresCount}`, requestId);
    }

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "CREATE_EXAM",
      resourceType: "Exam",
      resourceId: exam.id,
      outcome: "ALLOWED",
      metadata: {
        assignedCentresCount,
        deliveryMode: exam.deliveryMode,
        jobId,
      },
    });

    return NextResponse.json({ ...exam, assignedCentresCount, jobId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
