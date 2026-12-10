import crypto from "node:crypto";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { prisma } from "@/lib/db/prisma";
import { assertExamMutable, LifecycleError } from "@/services/exams/lifecycle";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";
import {
  generateAndOptimisePapers,
  GENERATOR_ALGORITHM_VERSION,
} from "@/services/paper-generation/generator";
import { syncRosterPapersForExam } from "@/services/candidates/roster-service";

export interface GenerationExecutionResult {
  examId: string;
  generationRunId: string;
  paperCount: number;
  optimisationIterations: number;
  runtimeMs: number;
  maxSpread: number;
  validationPassed: boolean;
}

export async function executeExamGeneration(params: {
  examId: string;
  actorId: string;
  actorRole: string;
  seed?: string;
  scheduledJobId?: string;
  requestId?: string;
}): Promise<GenerationExecutionResult> {
  const requestId = params.requestId ?? crypto.randomUUID();
  const seed = params.seed ?? `exam-${params.examId}-${Date.now()}`;

  const existing = await prisma.exam.findUnique({ where: { id: params.examId } });
  if (!existing) {
    throw new Error(`Exam not found: ${params.examId}`);
  }

  assertExamMutable(existing.status);

  // Atomic concurrency lock: prevent concurrent generation runs
  const lock = await prisma.exam.updateMany({
    where: {
      id: params.examId,
      generationJobs: params.scheduledJobId
        ? { some: { id: params.scheduledJobId, status: "RUNNING", scheduledFor: { lte: new Date() } } }
        : { none: {} },
      status: { in: ["DRAFT", "SCHEDULED", "GENERATED", "VALIDATED", "FAILED"] },
    },
    data: { status: "GENERATING" },
  });

  if (lock.count === 0) {
    throw new LifecycleError(
      409,
      "GENERATION_NOT_CLAIMED",
      "Generation requires a due worker claim or an unscheduled examination"
    );
  }

  const run = await prisma.generationRun.create({
    data: {
      examId: params.examId,
      status: "RUNNING",
      algorithmVersion: GENERATOR_ALGORITHM_VERSION,
      randomSeed: seed,
    },
  });

  try {
    const centres = await prisma.centre.findMany({
      where: { status: "ACTIVE" },
      orderBy: { code: "asc" },
      select: { id: true },
    });
    if (centres.length !== 500) {
      throw new Error(`Expected 500 active centres, found ${centres.length}`);
    }

    const questions = await prisma.question.findMany({
      where: { validationStatus: "VALID" },
      select: {
        id: true,
        version: true,
        topicId: true,
        setterId: true,
        difficulty: true,
      },
    });
    if (questions.length < 3000) {
      throw new Error(`Expected >= 3,000 valid questions, found ${questions.length}`);
    }

    const result = generateAndOptimisePapers({
      questions,
      centreIds: centres.map((c) => c.id),
      questionsPerTopic: existing.questionsPerTopic,
      maxQuestionsPerSetter: existing.maxQuestionsPerSetter,
      fairnessThreshold: existing.fairnessThreshold,
      seed,
    });

    // Replace any prior unfrozen generation artifacts cleanly
    await prisma.paper.deleteMany({ where: { examId: params.examId } });
    await prisma.examCentre.deleteMany({ where: { examId: params.examId } });

    // Persist ExamCentre (500)
    await prisma.examCentre.createMany({
      data: centres.map((c) => ({
        examId: params.examId,
        centreId: c.id,
        assignmentStatus: "ASSIGNED",
      })),
    });

    // Persist Papers (500) in chunks and fetch IDs
    for (let i = 0; i < result.papers.length; i += 100) {
      await prisma.paper.createMany({
        data: result.papers.slice(i, i + 100).map((p) => ({
          examId: params.examId,
          centreId: p.centreId,
          setName: p.setName,
          status: "GENERATED",
          questionSetHash: p.questionSetHash,
          expectedScoreNegativeOne: p.expectedScores.negOne,
          expectedScoreZero: p.expectedScores.zero,
          expectedScorePositiveOne: p.expectedScores.posOne,
        })),
      });
    }

    const persistedPapers = await prisma.paper.findMany({
      where: { examId: params.examId },
      select: { id: true, centreId: true },
    });
    const paperIdByCentre = new Map(persistedPapers.map((p) => [p.centreId, p.id]));

    // Build 45,000 PaperQuestion rows and insert in chunks of 2,500
    const pqRows: Array<{
      paperId: string;
      questionId: string;
      questionVersion: number;
      position: number;
    }> = [];
    for (const p of result.papers) {
      const paperId = paperIdByCentre.get(p.centreId)!;
      for (let pos = 0; pos < p.questionIds.length; pos++) {
        pqRows.push({
          paperId,
          questionId: p.questionIds[pos],
          questionVersion: p.questionVersions[pos],
          position: pos + 1,
        });
      }
    }

    for (let i = 0; i < pqRows.length; i += 2500) {
      await prisma.paperQuestion.createMany({
        data: pqRows.slice(i, i + 2500),
      });
    }

    // Persist FairnessReports (3 levels)
    await prisma.fairnessReport.createMany({
      data: result.fairness.metrics.map((m) => ({
        examId: params.examId,
        generationRunId: run.id,
        abilityLevel: m.abilityLevel,
        minimumExpectedScore: m.minimumExpectedScore,
        maximumExpectedScore: m.maximumExpectedScore,
        meanExpectedScore: m.meanExpectedScore,
        standardDeviation: m.standardDeviation,
        scoreSpread: m.scoreSpread,
        threshold: existing.fairnessThreshold,
        passed: m.passed,
      })),
    });

    // Independently validate persisted batch
    const validation = await validateExamPaperBatchIndependently(params.examId);
    if (!validation.passed) {
      throw new Error(`Independent validation failed: ${validation.failures.join("; ")}`);
    }

    await prisma.generationRun.update({
      where: { id: run.id },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        generatedPaperCount: result.papers.length,
        optimisationIterations: result.optimisationIterations,
      },
    });

    await prisma.exam.update({
      where: { id: params.examId },
      data: {
        status: "VALIDATED",
        activeGenerationRunId: run.id,
      },
    });

    await syncRosterPapersForExam(params.examId);

    await recordAuditEvent({
      requestId,
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: "EXAM_GENERATE_PAPERS",
      resourceType: "Exam",
      resourceId: params.examId,
      outcome: "ALLOWED",
      metadata: {
        generationRunId: run.id,
        paperCount: result.papers.length,
        iterations: result.optimisationIterations,
        maxSpread: Number(result.fairness.maxSpreadAcrossAbilities.toFixed(4)),
      },
    });

    return {
      examId: params.examId,
      generationRunId: run.id,
      paperCount: result.papers.length,
      optimisationIterations: result.optimisationIterations,
      runtimeMs: result.runtimeMs,
      maxSpread: result.fairness.maxSpreadAcrossAbilities,
      validationPassed: validation.passed,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Unknown generation failure";
    await prisma.generationRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        failureReason: reason.slice(0, 1000),
      },
    });
    // Recover exam status back to DRAFT
    await prisma.exam.update({
      where: { id: params.examId },
      data: { status: "DRAFT" },
    });
    await recordAuditEvent({
      requestId,
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: "EXAM_GENERATE_PAPERS",
      resourceType: "Exam",
      resourceId: params.examId,
      outcome: "ERROR",
      reasonCode: reason.slice(0, 120),
    });
    throw err;
  }
}
