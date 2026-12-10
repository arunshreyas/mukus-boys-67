import "dotenv/config";
import { verifyAuditLogChain } from "@/lib/audit/verify-chain";
import { prisma } from "@/lib/db/prisma";
import { getConnectivityStats, simulateConnectivity } from "@/services/centres/connectivity";
import {
  freezeAndSignExamCommitment,
  verifyExamCommitment,
} from "@/services/commitments/assignment-commitment";
import { assertExamMutable } from "@/services/exams/lifecycle";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";
import {
  runDueGenerationJobs,
  scheduleExamGeneration,
} from "@/services/scheduler/generation-scheduler";

async function main() {
  const t0 = Date.now();
  console.log("=== GHOST PAPER Full-Scale Phase 1 + Phase 2 E2E Integration ===");

  // 1-3. Verify bank, identities, centres
  const validQ = await prisma.question.count({ where: { validationStatus: "VALID" } });
  const trustee = await prisma.user.findFirst({ where: { role: "TRUSTEE", status: "ACTIVE" } });
  const centreCount = await prisma.centre.count();
  if (validQ !== 3000 || !trustee || centreCount !== 500) {
    throw new Error(`Foundation check failed: q=${validQ}, trustee=${Boolean(trustee)}, centres=${centreCount}`);
  }

  // 4. Simulate 400 online & 100 offline centres
  const sim = await simulateConnectivity({ seed: "phase2-e2e-2026", offlineCount: 100 });
  const connStats = await getConnectivityStats();
  console.log(`Connectivity: online=${connStats.online}, offline=${connStats.offline}, seed=${sim.seed}`);

  // 5. Create isolated test examination
  const now = Date.now();
  const examName = `Phase 2 E2E Exam (${new Date(now).toISOString()})`;
  const exam = await prisma.exam.create({
    data: {
      name: examName,
      description: "Isolated Phase 2 E2E verification exam",
      deliveryMode: "PHYSICAL",
      releaseTime: new Date(now + 4 * 3600_000),
      startTime: new Date(now + 5 * 3600_000),
      endTime: new Date(now + 8 * 3600_000),
      createdBy: trustee.id,
      status: "DRAFT",
    },
  });
  console.log(`Created isolated exam: ${exam.id}`);

  // 6. Schedule generation job (due now)
  const sched = await scheduleExamGeneration({
    examId: exam.id,
    scheduledFor: new Date(now - 1000),
    seed: `e2e-seed-${exam.id}`,
    actorId: trustee.id,
    actorRole: trustee.role,
  });
  console.log(`Scheduled job: ${sched.job.id}`);

  // 7-11. Execute due job -> generates 500 papers, optimises fairness, validates, persists 45,000 rows
  const tGenStart = Date.now();
  const workerRes = await runDueGenerationJobs({ limit: 5, actorId: trustee.id, actorRole: trustee.role });
  const genDuration = Date.now() - tGenStart;
  console.log(`Scheduler worker processed ${workerRes.processed} job(s) in ${genDuration}ms:`, workerRes.results);

  // 12. Independently validate persisted assignments
  const tValStart = Date.now();
  const valReport = await validateExamPaperBatchIndependently(exam.id);
  const valDuration = Date.now() - tValStart;
  console.log(`Independent validation passed=${valReport.passed} in ${valDuration}ms`);
  console.log(`  Papers=${valReport.paperCount}, UniqueSets=${valReport.uniquePaperSetCount}, Assignments=${valReport.totalAssignmentCount}`);
  if (valReport.fairness) {
    for (const m of valReport.fairness.metrics) {
      console.log(
        `  theta=${String(m.abilityLevel).padStart(2)}: min=${m.minimumExpectedScore.toFixed(4)} max=${m.maximumExpectedScore.toFixed(4)} mean=${m.meanExpectedScore.toFixed(4)} stdDev=${m.standardDeviation.toFixed(4)} spread=${m.scoreSpread.toFixed(4)} passed=${m.passed}`
      );
    }
  }

  // 13-14. Freeze & sign Ed25519 assignment commitment
  const { commitment } = await freezeAndSignExamCommitment({
    examId: exam.id,
    actorId: trustee.id,
    actorRole: trustee.role,
  });
  console.log(`Frozen & signed commitment: ${commitment.id} (key=${commitment.signingKeyId}, isDevKey=${commitment.isDevKey}, hash=${commitment.commitmentHash})`);

  // 15. Verify commitment
  const commVerify = await verifyExamCommitment(exam.id);
  console.log(`Commitment verification: verified=${commVerify.verified}, hashMatches=${commVerify.hashMatches}, signatureValid=${commVerify.signatureValid}`);

  // 16. Confirm frozen modification rejection
  let frozenRejected = false;
  try {
    assertExamMutable("FROZEN");
  } catch {
    frozenRejected = true;
  }
  console.log(`Frozen modification rejected: ${frozenRejected}`);

  // 17. Verify audit chain
  const auditCheck = await verifyAuditLogChain();
  console.log(`Audit chain: total=${auditCheck.totalEntries}, hashMismatches=${auditCheck.hashMismatches}, brokenLinks=${auditCheck.brokenLinks}`);
  console.log(`Total E2E runtime: ${Date.now() - t0}ms`);

  if (!valReport.passed || !commVerify.verified || !frozenRejected) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("Phase 2 E2E failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
