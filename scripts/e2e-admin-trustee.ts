import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { verifyAuditLogChain } from "@/lib/audit/verify-chain";
import { recordApiRequestLog } from "@/lib/audit/request-logger";
import { resolveUserByClerkId, assertActiveIdentity } from "@/lib/auth/auth-service";

async function main() {
  console.log("=== GHOST PAPER Admin & Trustee Live DB Verification ===");

  // 1. Verify all 5 named Trustees are ACTIVE & linked so Clerk sign-in resolves cleanly
  const trustees = await prisma.user.findMany({
    where: { role: "TRUSTEE" },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      clerkId: true,
      role: true,
      status: true,
      isSynthetic: true,
      identityLinked: true,
      centreId: true,
    },
  });
  assert.equal(trustees.length, 5, "Expected 5 trustees");
  for (const t of trustees) {
    assert.ok(t.clerkId && t.clerkId.startsWith("user_"), `Trustee ${t.name} missing real clerkId`);
    assert.equal(t.identityLinked, true, `Trustee ${t.name} must have identityLinked=true`);
    assert.equal(t.isSynthetic, false, `Trustee ${t.name} must have isSynthetic=false`);
    const resolved = await resolveUserByClerkId(t.clerkId);
    const active = assertActiveIdentity(resolved, t.clerkId);
    assert.equal(active.role, "TRUSTEE");
  }
  console.log("1. All 5 linked Trustees pass assertActiveIdentity:", trustees.map((t) => t.name));

  // 2. Verify ApiRequestLog persistence & queryability
  const testReqId = crypto.randomUUID();
  await recordApiRequestLog({
    requestId: testReqId,
    method: "GET",
    endpoint: "/api/v1/trustee/overview",
    statusCode: 200,
    durationMs: 42,
    actorId: trustees[0].id,
    actorRole: "TRUSTEE",
    outcome: "ALLOWED",
  });
  const logged = await prisma.apiRequestLog.findFirst({
    where: { requestId: testReqId },
  });
  assert.ok(logged, "ApiRequestLog row must persist");
  assert.equal(logged.statusCode, 200);
  console.log("2. ApiRequestLog persisted & queried:", logged.id);

  // 3. Verify AuditLog chain integrity & Centres & Frozen Exams
  const [chain, examCount, centreCount] = await Promise.all([
    verifyAuditLogChain(),
    prisma.exam.count(),
    prisma.centre.count(),
  ]);
  assert.equal(chain.hashMismatches, 0);
  assert.equal(chain.brokenLinks, 0);
  assert.equal(centreCount, 500);
  console.log("3. DB Summary:", {
    totalEntries: chain.totalEntries,
    verifiedEntries: chain.verifiedEntries,
    hashMismatches: chain.hashMismatches,
    passed: chain.passed,
    examCount,
    centreCount,
  });
}

main()
  .catch((err) => {
    console.error("Admin/Trustee verification failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
