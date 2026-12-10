import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { validateQuestionBankInDatabase } from "@/services/ingestion/bank-validator";

async function main() {
  const result = await validateQuestionBankInDatabase();
  console.log("=== GHOST PAPER Database Constraint Validation ===");
  console.log(`Status:    ${result.passed ? "PASS" : "FAIL"}`);
  console.log(`Questions: ${result.totalQuestions} / ${result.targetQuestions}`);
  console.log(`Topics:    ${result.topicCount} / ${result.targetTopicCount}`);
  console.log(`Setters:   ${result.setterCount} / ${result.targetSetterCount}`);
  console.log(`Missing Answer Keys: ${result.missingAnswerKeyCount}`);
  console.log(`Broken Assets:       ${result.brokenAssetCount}`);
  console.log(`Duplicate Fingerprints: ${result.duplicateFingerprintCount}`);

  if (result.feasibility) {
    console.log("\n=== Preliminary 500-Paper Feasibility Check ===");
    console.log(`Papers Generated:     ${result.feasibility.papersGenerated}`);
    console.log(`Unique Paper Sets:    ${result.feasibility.uniquePapersCount}`);
    console.log(`9/Topic Met:          ${result.feasibility.allTopicConstraintsMet}`);
    console.log(`<=6/Setter Met:       ${result.feasibility.allSetterConstraintsMet}`);
    console.log(`Spread <= 0.5 Passed: ${result.feasibility.passed}`);
    for (const [theta, stats] of Object.entries(result.feasibility.spreadByTheta)) {
      console.log(
        `  theta=${theta.padStart(2)}: min=${stats.min} max=${stats.max} mean=${stats.mean} spread=${stats.spread}`
      );
    }
  }

  if (result.failures.length > 0) {
    console.log("\nConstraint Failures:");
    for (const f of result.failures) {
      console.log(`  - ${f}`);
    }
  }

  if (result.topicsFailing300.length > 0) {
    console.log("\nPer-Topic Diagnostics:");
    for (const t of result.topicsFailing300) {
      console.log(`  - ${t.code} (${t.name}): ${t.count}/300 (shortage: ${t.shortage})`);
    }
  }

  if (!result.passed) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("Validation error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
