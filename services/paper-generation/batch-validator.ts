import { prisma } from "@/lib/db/prisma";
import {
  computePaperExpectedScores,
  evaluateBatchFairness,
  type BatchFairnessEvaluation,
} from "@/services/fairness/irt-model";
import { computeCanonicalQuestionSetHash } from "@/services/paper-generation/generator";

export interface IndependentValidationReport {
  examId: string;
  passed: boolean;
  paperCount: number;
  distinctCentreCount: number;
  totalAssignmentCount: number;
  uniquePaperSetCount: number;
  topicViolations: number;
  setterViolations: number;
  duplicateQuestionInPaperViolations: number;
  invalidQuestionVersionCount: number;
  invalidCentreAssignmentCount: number;
  fairness: BatchFairnessEvaluation | null;
  failures: string[];
}

export async function validateExamPaperBatchIndependently(
  examId: string
): Promise<IndependentValidationReport> {
  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) {
    throw new Error(`Exam not found: ${examId}`);
  }

  const examCentres = await prisma.examCentre.findMany({
    where: { examId },
    select: { centreId: true },
  });
  const validCentreSet = new Set(examCentres.map((ec) => ec.centreId));

  const papers = await prisma.paper.findMany({
    where: { examId },
    select: {
      id: true,
      centreId: true,
      questionSetHash: true,
    },
  });

  const assignments = await prisma.paperQuestion.findMany({
    where: { paper: { examId } },
    select: {
      paperId: true,
      questionId: true,
      questionVersion: true,
      position: true,
      question: {
        select: {
          topicId: true,
          setterId: true,
          difficulty: true,
          version: true,
          validationStatus: true,
        },
      },
    },
  });

  const byPaper = new Map<string, typeof assignments>();
  for (const a of assignments) {
    const arr = byPaper.get(a.paperId) ?? [];
    arr.push(a);
    byPaper.set(a.paperId, arr);
  }

  const failures: string[] = [];
  const distinctCentres = new Set(papers.map((p) => p.centreId));
  const canonicalSetHashes = new Set<string>();

  let topicViolations = 0;
  let setterViolations = 0;
  let duplicateQuestionInPaperViolations = 0;
  let invalidQuestionVersionCount = 0;
  let invalidCentreAssignmentCount = 0;

  const paperScores = [];

  for (const paper of papers) {
    if (!validCentreSet.has(paper.centreId)) {
      invalidCentreAssignmentCount++;
    }

    const items = byPaper.get(paper.id) ?? [];
    if (items.length !== exam.questionCount) {
      topicViolations++;
    }

    const qIdSet = new Set<string>();
    const topicCounts = new Map<string, number>();
    const setterCounts = new Map<string, number>();
    const difficulties: number[] = [];

    for (const item of items) {
      if (qIdSet.has(item.questionId)) {
        duplicateQuestionInPaperViolations++;
      }
      qIdSet.add(item.questionId);

      if (
        item.question.version !== item.questionVersion ||
        (item.question.validationStatus !== "VALID" &&
          item.question.validationStatus !== "FROZEN")
      ) {
        invalidQuestionVersionCount++;
      }

      topicCounts.set(
        item.question.topicId,
        (topicCounts.get(item.question.topicId) ?? 0) + 1
      );
      setterCounts.set(
        item.question.setterId,
        (setterCounts.get(item.question.setterId) ?? 0) + 1
      );
      difficulties.push(item.question.difficulty);
    }

    if (topicCounts.size !== 10) {
      topicViolations++;
    } else {
      for (const cnt of topicCounts.values()) {
        if (cnt !== exam.questionsPerTopic) {
          topicViolations++;
          break;
        }
      }
    }

    for (const cnt of setterCounts.values()) {
      if (cnt > exam.maxQuestionsPerSetter) {
        setterViolations++;
        break;
      }
    }

    const recomputedHash = computeCanonicalQuestionSetHash(
      items.map((i) => i.questionId)
    );
    canonicalSetHashes.add(recomputedHash);

    paperScores.push(computePaperExpectedScores(difficulties));
  }

  if (papers.length !== 500) {
    failures.push(`PAPER_COUNT_MISMATCH: actual=${papers.length}, expected=500`);
  }
  if (distinctCentres.size !== 500) {
    failures.push(`CENTRE_COUNT_MISMATCH: actual=${distinctCentres.size}, expected=500`);
  }
  if (assignments.length !== 500 * exam.questionCount) {
    failures.push(
      `ASSIGNMENT_COUNT_MISMATCH: actual=${assignments.length}, expected=${500 * exam.questionCount}`
    );
  }
  if (canonicalSetHashes.size !== papers.length) {
    failures.push(
      `DUPLICATE_PAPER_SETS: unique=${canonicalSetHashes.size}, total=${papers.length}`
    );
  }
  if (topicViolations > 0) failures.push(`TOPIC_VIOLATIONS:${topicViolations}`);
  if (setterViolations > 0) failures.push(`SETTER_VIOLATIONS:${setterViolations}`);
  if (duplicateQuestionInPaperViolations > 0) {
    failures.push(`DUPLICATE_QUESTIONS_IN_PAPER:${duplicateQuestionInPaperViolations}`);
  }
  if (invalidQuestionVersionCount > 0) {
    failures.push(`INVALID_QUESTION_VERSIONS:${invalidQuestionVersionCount}`);
  }
  if (invalidCentreAssignmentCount > 0) {
    failures.push(`INVALID_CENTRE_ASSIGNMENTS:${invalidCentreAssignmentCount}`);
  }

  const fairness =
    paperScores.length > 0
      ? evaluateBatchFairness(paperScores, exam.fairnessThreshold)
      : null;

  if (!fairness || !fairness.passed) {
    failures.push(
      `FAIRNESS_THRESHOLD_FAILED: maxSpread=${fairness?.maxSpreadAcrossAbilities.toFixed(4) ?? "N/A"} > ${exam.fairnessThreshold}`
    );
  }

  return {
    examId,
    passed: failures.length === 0,
    paperCount: papers.length,
    distinctCentreCount: distinctCentres.size,
    totalAssignmentCount: assignments.length,
    uniquePaperSetCount: canonicalSetHashes.size,
    topicViolations,
    setterViolations,
    duplicateQuestionInPaperViolations,
    invalidQuestionVersionCount,
    invalidCentreAssignmentCount,
    fairness,
    failures,
  };
}
