import crypto from "node:crypto";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { prisma } from "@/lib/db/prisma";
import {
  assertExamMutable,
  assertValidExamTransition,
  LifecycleError,
} from "@/services/exams/lifecycle";
import { executeExamGeneration } from "@/services/paper-generation/orchestrator";
import { freezeAndSignExamCommitment } from "@/services/commitments/assignment-commitment";
import { encryptExamPapers, PackageCryptoError } from "@/services/crypto/paper-package";
import { prepareExamDistribution } from "@/services/distribution/distribution-service";

export function getPreparationLeadTimes() {
  const allowDemoSchedule = process.env.NODE_ENV !== "production" || process.env.VERCEL_ENV === "preview";
  const demoSchedule = allowDemoSchedule && process.env.EXAM_DEMO_SCHEDULE === "1";
  return {
    demoSchedule,
    generationMinutes: demoSchedule ? 0 : 180,
    distributionMinutes: demoSchedule ? 0 : 30,
  };
}

export function computeDefaultScheduleTargets(releaseTime: Date) {
  const { demoSchedule, generationMinutes, distributionMinutes } = getPreparationLeadTimes();
  return {
    generationStartAt: demoSchedule ? new Date() : new Date(releaseTime.getTime() - generationMinutes * 60_000),
    distributionDeadline: new Date(releaseTime.getTime() - distributionMinutes * 60_000),
  };
}

export async function scheduleExamGeneration(params: {
  examId: string;
  scheduledFor?: Date;
  seed?: string;
  actorId: string;
  actorRole: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({ where: { id: params.examId } });
  if (!exam) {
    throw new LifecycleError(422, "EXAM_NOT_FOUND", "Examination not found");
  }

  assertExamMutable(exam.status);
  if (exam.status !== "SCHEDULED") {
    assertValidExamTransition(exam.status, "SCHEDULED");
  }

  const activeJob = await prisma.generationJob.findFirst({
    where: {
      examId: params.examId,
      status: { in: ["PENDING", "RUNNING"] },
    },
  });
  if (activeJob) {
    throw new LifecycleError(
      409,
      "DUPLICATE_GENERATION_JOB",
      "A pending or running generation job already exists for this examination"
    );
  }

  const defaults = computeDefaultScheduleTargets(exam.releaseTime);
  const scheduledFor = params.scheduledFor ?? exam.generationStartAt ?? defaults.generationStartAt;
  const randomSeed = params.seed ?? crypto.randomBytes(32).toString("hex");

  const [updatedExam, job] = await prisma.$transaction([
    prisma.exam.update({
      where: { id: params.examId },
      data: {
        status: "SCHEDULED",
        generationStartAt: scheduledFor,
        distributionDeadline: exam.distributionDeadline ?? defaults.distributionDeadline,
      },
    }),
    prisma.generationJob.create({
      data: {
        examId: params.examId,
        status: "PENDING",
        scheduledFor,
        randomSeed,
        createdBy: params.actorId,
      },
    }),
  ]);

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: "EXAM_SCHEDULE_GENERATION",
    resourceType: "GenerationJob",
    resourceId: job.id,
    outcome: "ALLOWED",
    metadata: { examId: params.examId, scheduledFor: scheduledFor.toISOString() },
  });

  return { exam: updatedExam, job };
}

export async function runDueGenerationJobs(params: {
  limit?: number;
  examId?: string;
  actorId?: string;
  actorRole?: string;
} = {}) {
  const limit = params.limit ?? 5;
  const actorId = params.actorId ?? "SYSTEM_SCHEDULER";
  const actorRole = params.actorRole ?? "SYSTEM";
  const now = new Date();

  const candidates = await prisma.generationJob.findMany({
    where: {
      ...(params.examId ? { examId: params.examId } : {}),
      scheduledFor: { lte: now },
      status: "PENDING",
    },
    orderBy: { scheduledFor: "asc" },
    take: limit,
  });

  const results: Array<{
    jobId: string;
    examId: string;
    status: "COMPLETED" | "FAILED" | "SKIPPED";
    finalExamStatus?: string;
    generationRunId?: string;
    error?: string;
  }> = [];

  for (const job of candidates) {
    if (job.attempts >= job.maxAttempts) {
      results.push({ jobId: job.id, examId: job.examId, status: "SKIPPED", error: "MAX_ATTEMPTS_EXCEEDED" });
      continue;
    }

    const claim = await prisma.generationJob.updateMany({
      where: { id: job.id, status: job.status },
      data: {
        status: "RUNNING",
        lockedAt: new Date(),
        attempts: { increment: 1 },
      },
    });
    if (claim.count === 0) continue;

    const requestId = crypto.randomUUID();
    try {
      let currentExam = await prisma.exam.findUnique({
        where: { id: job.examId },
        select: { id: true, status: true, releaseTime: true },
      });
      if (!currentExam) {
        throw new LifecycleError(422, "EXAM_NOT_FOUND", "Examination not found");
      }

      if (currentExam.releaseTime <= new Date() && currentExam.status !== "DISTRIBUTED") {
        throw new LifecycleError(409, "PREPARATION_WINDOW_CLOSED", "Preparation did not complete before authorised release time");
      }

      let generationRunId: string | undefined = job.generationRunId ?? undefined;

      if (["DRAFT", "SCHEDULED", "FAILED"].includes(currentExam.status)) {
        const exec = await executeExamGeneration({
          examId: job.examId,
          actorId,
          actorRole,
          seed: job.randomSeed,
          scheduledJobId: job.id,
        });
        generationRunId = exec.generationRunId;
        currentExam = { ...currentExam, status: "VALIDATED" };
      }

      if (currentExam.status === "VALIDATED") {
        await freezeAndSignExamCommitment({
          examId: job.examId,
          actorId,
          actorRole,
          requestId,
        });
        currentExam = { ...currentExam, status: "FROZEN" };
      }

      if (currentExam.status === "FROZEN") {
        await encryptExamPapers({
          examId: job.examId,
          actorId,
          requestId,
        });
        currentExam = { ...currentExam, status: "ENCRYPTED" };
      }

      if (currentExam.status === "ENCRYPTED") {
        if (currentExam.releaseTime <= new Date()) {
          throw new LifecycleError(409, "PREPARATION_WINDOW_CLOSED", "Preparation did not complete before authorised release time");
        }
        await prepareExamDistribution({
          examId: job.examId,
          actorId,
          requestId,
        });
        currentExam = { ...currentExam, status: "DISTRIBUTED" };
      }

      if (currentExam.status !== "DISTRIBUTED") {
        throw new LifecycleError(409, "UNEXPECTED_PREPARATION_STATE", `Cannot complete preparation from ${currentExam.status}`);
      }

      await prisma.generationJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          generationRunId,
          lastError: null,
        },
      });

      results.push({
        jobId: job.id,
        examId: job.examId,
        status: "COMPLETED",
        finalExamStatus: currentExam.status,
        generationRunId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Scheduler execution error";
      await prisma.generationJob.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          lastError: msg.slice(0, 1000),
        },
      });
      await recordAuditEvent({
        requestId,
        actorId,
        actorRole,
        action: "EXAM_PREPARATION_FAILED",
        resourceType: "Exam",
        resourceId: job.examId,
        outcome: "DENIED",
        reasonCode: err instanceof LifecycleError || err instanceof PackageCryptoError ? err.code : "PREPARATION_ERROR",
      });
      results.push({
        jobId: job.id,
        examId: job.examId,
        status: "FAILED",
        error: msg,
      });
    }
  }

  return { processed: results.length, results };
}
