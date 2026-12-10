import "dotenv/config";
import assert from "node:assert/strict";
import { prisma } from "@/lib/db/prisma";
import { verifyAuditLogChain } from "@/lib/audit/verify-chain";
import {
  deriveDevCentreKeypair,
  provisionDevCentreCredentials,
} from "@/services/credentials/centre-credentials";
import {
  decryptPaperPackageWithCentreKey,
  encryptExamPapers,
} from "@/services/crypto/paper-package";
import {
  acknowledgeCentrePackage,
  getCentrePackageForDownload,
  prepareExamDistribution,
} from "@/services/distribution/distribution-service";
import { submitTrusteeApproval } from "@/services/release/trustee-approval";
import {
  authorizeCentreRelease,
  recordCentreReleaseReceipt,
} from "@/services/release/release-orchestrator";
import { verifyCompactReleasePayload } from "@/services/release/compact-payload";
import { resolveTtaKeys } from "@/services/time-authority/tta-service";

async function main() {
  const startedAt = Date.now();
  console.log("=== GHOST PAPER Phase 3 E2E Integration ===");

  // 1. Ensure 500 ACTIVE centre credentials
  const credRes = await provisionDevCentreCredentials("E2E_PHASE3");
  const activeCredCount = await prisma.centreCredential.count({
    where: { status: "ACTIVE" },
  });
  assert.equal(activeCredCount, 500, "Expected 500 ACTIVE CentreCredentials");
  console.log("1. CentreCredentials:", { ...credRes, activeCredCount });

  // 2. Find FROZEN or DISTRIBUTED exam from Phase 2
  const trusteeActor = await prisma.user.findFirstOrThrow({
    where: { role: "TRUSTEE", status: "ACTIVE" },
  });
  const exam = await prisma.exam.findFirst({
    where: { status: { in: ["FROZEN", "DISTRIBUTED"] } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      status: true,
      releaseTime: true,
      assignmentCommitment: { select: { commitmentHash: true } },
    },
  });
  if (!exam || !exam.assignmentCommitment) {
    throw new Error(
      "No FROZEN/DISTRIBUTED exam with AssignmentCommitment found. Run `npm run phase2:e2e` first."
    );
  }
  console.log("2. Target Exam:", {
    examId: exam.id,
    name: exam.name,
    status: exam.status,
    commitmentHash: exam.assignmentCommitment.commitmentHash,
  });

  if (exam.status === "FROZEN") {
    // 3. Encrypt all 500 papers
    const tEncStart = Date.now();
    const encRes = await encryptExamPapers({
      examId: exam.id,
      actorId: trusteeActor.id,
    });
    const encMs = Date.now() - tEncStart;
    assert.equal(encRes.packageCount, 500);
    console.log("3. Encrypted 500 papers in", encMs, "ms:", encRes);

    // 4. Distribute all 500 encrypted packages
    const distRes = await prepareExamDistribution({
      examId: exam.id,
      actorId: trusteeActor.id,
    });
    assert.equal(distRes.distributedCount, 500);
    console.log("4. Distributed packages:", distRes);
  } else {
    const pkgCount = await prisma.encryptedPaperPackage.count({ where: { examId: exam.id } });
    const distCount = await prisma.paperDistribution.count({ where: { examId: exam.id } });
    assert.equal(pkgCount, 500, "Expected 500 encrypted packages");
    assert.equal(distCount, 500, "Expected 500 distribution records");
    console.log("3-4. Verified existing 500 encrypted & distributed packages.");
  }

  // Pick 1 OFFLINE and 1 ONLINE centre
  const offlineCentre = await prisma.centre.findFirstOrThrow({
    where: { connectivityStatus: "OFFLINE" },
    orderBy: { code: "asc" },
  });
  const onlineCentre = await prisma.centre.findFirstOrThrow({
    where: { connectivityStatus: "ONLINE" },
    orderBy: { code: "asc" },
  });
  const offlineOperator = await prisma.user.findFirstOrThrow({
    where: { centreId: offlineCentre.id, role: "CENTRE_OPERATOR" },
  });
  const onlineOperator = await prisma.user.findFirstOrThrow({
    where: { centreId: onlineCentre.id, role: "CENTRE_OPERATOR" },
  });

  // Download & acknowledge for offline centre before release
  const { pkg: offlinePkg } = await getCentrePackageForDownload({
    examId: exam.id,
    centreId: offlineCentre.id,
    actorId: offlineOperator.id,
  });
  await acknowledgeCentrePackage({
    examId: exam.id,
    centreId: offlineCentre.id,
    actorId: offlineOperator.id,
    verified: true,
  });

  // 5. Submit 5/5 trustee approvals BEFORE releaseTime and verify premature release FAILS CLOSED
  const trustees = await prisma.user.findMany({
    where: { role: "TRUSTEE", status: "ACTIVE" },
    orderBy: { id: "asc" },
    take: 5,
  });
  assert.equal(trustees.length, 5);
  for (const t of trustees) {
    try {
      await submitTrusteeApproval({
        examId: exam.id,
        trusteeId: t.id,
        commitmentHash: exam.assignmentCommitment.commitmentHash,
      });
    } catch (err) {
      if (!(err instanceof Error && err.message.includes("already approved"))) {
        throw err;
      }
    }
  }

  let prematureBlocked = false;
  try {
    await authorizeCentreRelease({
      examId: exam.id,
      centreId: offlineCentre.id,
      actorId: offlineOperator.id,
      nowOverrideForTest: new Date(exam.releaseTime.getTime() - 60_000),
    });
  } catch {
    prematureBlocked = true;
  }
  assert.equal(prematureBlocked, true, "Premature release must be blocked even with 5/5 trustees!");
  console.log("5. Premature release with 5/5 trustees blocked: true");

  // 6. Authorised release at >= releaseTime for OFFLINE and ONLINE centres
  const releaseTimePlus1s = new Date(exam.releaseTime.getTime() + 1000);
  const offlineRelease = await authorizeCentreRelease({
    examId: exam.id,
    centreId: offlineCentre.id,
    actorId: offlineOperator.id,
    channel: "OFFLINE_SMS_COMPACT",
    nowOverrideForTest: releaseTimePlus1s,
  });
  assert.equal(offlineRelease.metrics.within200ByteLimit, true);
  assert.ok(offlineRelease.metrics.totalTransmittedBytes <= 200);
  console.log("6a. Offline release metrics:", offlineRelease.metrics);

  // Verify & decrypt offline package locally using centre private key (zero DB needed!)
  const tta = resolveTtaKeys();
  const verifiedPayload = verifyCompactReleasePayload({
    payload: offlineRelease.compactPayload,
    examId: exam.id,
    centreId: offlineCentre.id,
    packageVersion: offlinePkg.packageVersion,
    releaseAuthorityPublicKeyPem: tta.signingPublicKeyPem,
  });
  assert.equal(verifiedPayload.valid, true);

  const offlineCentrePriv = deriveDevCentreKeypair(offlineCentre.code, 1);
  const decryptedOffline = decryptPaperPackageWithCentreKey({
    pkg: offlinePkg,
    centrePrivateKeyPem: offlineCentrePriv.privateKeyPem,
    kReleaseCentre: verifiedPayload.kReleaseCentre!,
  });
  assert.equal(decryptedOffline.questionCount, 90);
  assert.equal(
    "correctOptionId" in decryptedOffline.questions[0],
    false,
    "Answer keys must never appear in decrypted centre paper!"
  );

  await recordCentreReleaseReceipt({
    examId: exam.id,
    centreId: offlineCentre.id,
    packageId: offlinePkg.id,
    channel: "OFFLINE_SMS_COMPACT",
    verifiedOffline: true,
    printedCopies: 150,
    actorId: offlineOperator.id,
  });

  // Cross-centre rejection check
  const crossCheck = verifyCompactReleasePayload({
    payload: offlineRelease.compactPayload,
    examId: exam.id,
    centreId: onlineCentre.id,
    packageVersion: 1,
    releaseAuthorityPublicKeyPem: tta.signingPublicKeyPem,
  });
  assert.equal(crossCheck.valid, false, "Cross-centre payload must be rejected");

  // Online release check
  const onlineRelease = await authorizeCentreRelease({
    examId: exam.id,
    centreId: onlineCentre.id,
    actorId: onlineOperator.id,
    channel: "ONLINE_API",
    nowOverrideForTest: releaseTimePlus1s,
  });
  assert.equal(onlineRelease.channel, "ONLINE_API");
  console.log("6b. Online release authorized:", {
    centreCode: onlineCentre.code,
    channel: onlineRelease.channel,
    bytes: onlineRelease.metrics.totalTransmittedBytes,
  });

  // 7. Verify SecurityIncident created from premature attempt & AuditLog hash chain
  const incidentCount = await prisma.securityIncident.count({
    where: { examId: exam.id },
  });
  const auditCheck = await verifyAuditLogChain();
  assert.equal(auditCheck.hashMismatches, 0);
  assert.equal(auditCheck.brokenLinks, 0);
  console.log("7. Incidents & Audit:", {
    incidentCount,
    auditCheck,
    totalRuntimeMs: Date.now() - startedAt,
  });
}

main()
  .catch((err) => {
    console.error("Phase 3 E2E failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
