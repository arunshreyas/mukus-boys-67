import "dotenv/config";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { prisma } from "@/lib/db/prisma";
import { assertActiveIdentity } from "@/lib/auth/auth-service";
import { verifyAuditLogChain } from "@/lib/audit/verify-chain";
import {
  requestTrustedTimeAuthorization,
  sealTimeReleaseSecret,
  unsealTimeReleaseSecret,
} from "@/services/time-authority/tta-service";

async function main() {
  console.log("=== GHOST PAPER Full Platform Verification ===");

  const [questionCount, topicCount, setterCount, centreCount, examCount, trustees] =
    await Promise.all([
      prisma.question.count({ where: { validationStatus: "VALID" } }),
      prisma.topic.count(),
      prisma.user.count({ where: { role: "SETTER" } }),
      prisma.centre.count(),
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
    examCount,
    trustees: trustees.length,
  });

  assert.equal(topicCount, 10, "Expected 10 topics");
  assert.equal(setterCount, 40, "Expected 40 setters");
  assert.equal(centreCount, 500, "Expected 500 centres");
  assert.equal(trustees.length, 5, "Expected 5 trustees");
  assert.ok(questionCount >= 3000, `Expected >= 3000 valid questions, got ${questionCount}`);

  for (const t of trustees) {
    assertActiveIdentity(t, t.clerkId);
  }
  console.log("2. All 5 linked Trustees active and verified.");

  const chain = await verifyAuditLogChain();
  console.log("3. AuditLog hash chain verification:", chain);
  assert.equal(chain.passed, true, "AuditLog chain integrity must pass");

  // Verify TTA seal round-trip & fail-closed missing/premature policy guard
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
  console.log("4. TTA seal round-trip & fail-closed gate verified.");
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
