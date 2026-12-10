import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";
import { executeExamGeneration } from "@/services/paper-generation/orchestrator";

const DEMO_EXAM_NAME = "GHOST PAPER 2026 Full-Scale Demonstration Exam";

async function main() {
  console.log("=== GHOST PAPER Full-Scale Examination Demonstration ===");

  // 1. Verify Trustee user & 3,000 valid questions
  const trustee = await prisma.user.findFirst({
    where: { role: "TRUSTEE", status: "ACTIVE" },
  });
  if (!trustee) {
    throw new Error("No active TRUSTEE user found. Run npm run users:provision first.");
  }

  const validQCount = await prisma.question.count({ where: { validationStatus: "VALID" } });
  const activeCentreCount = await prisma.centre.count({ where: { status: "ACTIVE" } });
  console.log(`Bank: ${validQCount} VALID questions | Centres: ${activeCentreCount} ACTIVE`);

  // 2. Idempotent demonstration exam lookup or creation
  let exam = await prisma.exam.findFirst({
    where: { name: DEMO_EXAM_NAME },
    orderBy: { createdAt: "desc" },
  });

  if (!exam) {
    const now = Date.now();
    exam = await prisma.exam.create({
      data: {
        name: DEMO_EXAM_NAME,
        description: "Idempotent 500-centre x 90-question fairness demonstration exam",
        releaseTime: new Date(now + 3600_000),
        startTime: new Date(now + 7200_000),
        endTime: new Date(now + 18000_000),
        createdBy: trustee.id,
        status: "DRAFT",
      },
    });
    console.log(`Created demonstration exam: ${exam.id}`);
  } else {
    console.log(`Reusing existing demonstration exam: ${exam.id} (status=${exam.status})`);
  }

  // 3. Generate & optimise 500 papers if not already VALIDATED/FROZEN
  let genInfo = { optimisationIterations: 0, runtimeMs: 0 };
  if (exam.status === "DRAFT" || exam.status === "GENERATED") {
    const res = await executeExamGeneration({
      examId: exam.id,
      actorId: trustee.id,
      actorRole: trustee.role,
      seed: "ghost-paper-demo-exam-2026",
    });
    genInfo = {
      optimisationIterations: res.optimisationIterations,
      runtimeMs: res.runtimeMs,
    };
    console.log(
      `Generated ${res.paperCount} papers in ${res.runtimeMs}ms (${res.optimisationIterations} swap iterations)`
    );
  } else {
    const latestRun = await prisma.generationRun.findFirst({
      where: { examId: exam.id, status: "COMPLETED" },
      orderBy: { completedAt: "desc" },
    });
    if (latestRun) {
      genInfo.optimisationIterations = latestRun.optimisationIterations;
    }
  }

  // 4. Independently validate persisted records in Supabase PostgreSQL
  const report = await validateExamPaperBatchIndependently(exam.id);

  console.log("\n=== Independent Database Validation Report ===");
  console.log(`Exam ID:               ${report.examId}`);
  console.log(`Validation Passed:     ${report.passed}`);
  console.log(`Paper Count:           ${report.paperCount}`);
  console.log(`Distinct Centres:      ${report.distinctCentreCount}`);
  console.log(`Assignment Count:      ${report.totalAssignmentCount}`);
  console.log(`Unique Paper Sets:     ${report.uniquePaperSetCount}`);
  console.log(`Topic Violations:      ${report.topicViolations}`);
  console.log(`Setter Violations:     ${report.setterViolations}`);
  console.log(`Duplicate Questions:   ${report.duplicateQuestionInPaperViolations}`);
  console.log(`Optimisation Iters:    ${genInfo.optimisationIterations}`);
  console.log(`Generation Runtime:    ${genInfo.runtimeMs}ms`);

  if (report.fairness) {
    console.log("\n=== Fairness Spreads (Target <= 0.5) ===");
    for (const m of report.fairness.metrics) {
      console.log(
        `  theta=${String(m.abilityLevel).padStart(2)} | min=${m.minimumExpectedScore.toFixed(
          4
        )} max=${m.maximumExpectedScore.toFixed(4)} mean=${m.meanExpectedScore.toFixed(
          4
        )} spread=${m.scoreSpread.toFixed(4)} passed=${m.passed}`
      );
    }
  }

  if (!report.passed) {
    console.error("Failures:", report.failures);
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("Demo exam generation failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
