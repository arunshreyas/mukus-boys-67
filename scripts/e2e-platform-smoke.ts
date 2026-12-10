import "dotenv/config";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { prisma } from "@/lib/db/prisma";
import { assertActiveIdentity } from "@/lib/auth/auth-service";
import { verifyAuditLogChain } from "@/lib/audit/verify-chain";
import { verifyExamCommitment } from "@/services/commitments/assignment-commitment";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";
import { encodeCompactReleasePayload } from "@/services/release/compact-payload";
import {
  requestTrustedTimeAuthorization,
  sealTimeReleaseSecret,
  unsealTimeReleaseSecret,
} from "@/services/time-authority/tta-service";

async function main() {
  console.log("=== GHOST PAPER Full Product Audit & Verification ===");

  const [
    questionCount,
    topicCount,
    setterCount,
    centreCount,
    onlineCount,
    offlineCount,
    credCount,
    studentProfileCount,
    requestLogCount,
    examCount,
    trustees,
  ] = await Promise.all([
    prisma.question.count({ where: { validationStatus: "VALID" } }),
    prisma.topic.count(),
    prisma.user.count({ where: { role: "SETTER" } }),
    prisma.centre.count(),
    prisma.centre.count({ where: { connectivityStatus: "ONLINE" } }),
    prisma.centre.count({ where: { connectivityStatus: "OFFLINE" } }),
    prisma.centreCredential.count({ where: { status: "ACTIVE" } }),
    prisma.studentProfile.count(),
    prisma.apiRequestLog.count(),
    prisma.exam.count(),
    prisma.user.findMany({
      where: { role: "TRUSTEE" },
      orderBy: { name: "asc" },
    }),
  ]);

  console.log("1. Bank & Infrastructure Counts:", {
    questionCount,
    topicCount,
    setterCount,
    centreCount,
    onlineCount,
    offlineCount,
    credCount,
    studentProfileCount,
    requestLogCount,
    examCount,
    trustees: trustees.length,
  });

  assert.equal(topicCount, 10, "Expected 10 topics");
  assert.equal(setterCount, 40, "Expected 40 setters");
  assert.equal(centreCount, 500, "Expected 500 centres");
  assert.equal(onlineCount, 400, "Expected 400 ONLINE centres");
  assert.equal(offlineCount, 100, "Expected 100 OFFLINE centres");
  assert.equal(credCount, 500, "Expected 500 active centre credentials");
  assert.equal(trustees.length, 5, "Expected 5 trustees");
  assert.ok(questionCount >= 3000, `Expected >= 3000 valid questions, got ${questionCount}`);
  assert.ok(requestLogCount >= 1, "Expected persisted ApiRequestLog entries");

  for (const t of trustees) {
    assertActiveIdentity(t, t.clerkId);
  }
  console.log("2. All 5 linked Trustees active and verified.");

  const chain = await verifyAuditLogChain();
  console.log("3. AuditLog hash chain verification:", chain);
  assert.equal(chain.passed, true, "AuditLog chain integrity must pass");

  // Verify frozen exam commitment & 500-paper fairness batch
  const frozenExam = await prisma.exam.findFirst({
    where: { status: "FROZEN", assignmentCommitment: { isNot: null } },
    select: { id: true, name: true },
  });
  if (frozenExam) {
    const [commitmentCheck, batchCheck] = await Promise.all([
      verifyExamCommitment(frozenExam.id),
      validateExamPaperBatchIndependently(frozenExam.id),
    ]);
    console.log("4. Frozen Exam Verification:", {
      examId: frozenExam.id,
      commitmentVerified: commitmentCheck.verified,
      paperCount: batchCheck.paperCount,
      totalAssignmentCount: batchCheck.totalAssignmentCount,
      fairnessPassed: batchCheck.passed,
      spreads: batchCheck.fairness?.metrics.map((f) => ({
        theta: f.abilityLevel,
        spread: f.scoreSpread,
        passed: f.passed,
      })),
    });
    assert.equal(commitmentCheck.verified, true, "Ed25519 commitment must verify");
    assert.equal(batchCheck.passed, true, "500-paper IRT fairness must pass <= 0.5");
  }

  // Verify compact offline payload size <= 200 bytes
  const compact = encodeCompactReleasePayload({
    examId: "exam-audit-check",
    centreId: "CTR-001",
    packageVersion: 1,
    kReleaseCentre: crypto.randomBytes(32),
  });
  console.log("5. Compact Offline Payload Bytes:", compact.metrics);
  assert.equal(compact.metrics.within200ByteLimit, true, "Offline payload must be <= 200 bytes");

  // Verify TTA seal round-trip & fail-closed premature gate
  const sampleSecret = crypto.randomBytes(32);
  const sampleRelease = new Date(Date.now() + 3600_000);
  const sampleHash = "a".repeat(64);
  const sealed = sealTimeReleaseSecret({
    examId: "smoke-check-exam",
    releaseTime: sampleRelease,
    commitmentHash: sampleHash,
    timeSecret: sampleSecret,
  });
  const unsealed = unsealTimeReleaseSecret({
    examId: "smoke-check-exam",
    releaseTime: sampleRelease,
    commitmentHash: sampleHash,
    envelope: sealed,
  });
  assert.equal(unsealed.equals(sampleSecret), true, "TTA seal round-trip must succeed");

  await assert.rejects(
    () =>
      requestTrustedTimeAuthorization({
        examId: "non-existent-premature-check",
        nowOverrideForTest: new Date(0),
      }),
    { code: "RELEASE_POLICY_NOT_FOUND" }
  );
  console.log("6. TTA seal round-trip & fail-closed gate verified.");
}

main()
  .catch((err) => {
    console.error("Platform verification failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(process.exitCode ?? 0);
  });
