import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { verifyExamCommitment } from "@/services/commitments/assignment-commitment";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";
import {
  captureReleaseConnectivitySnapshot,
  getConnectivityStats,
} from "@/services/centres/connectivity";
import { enrollStudentInExam } from "@/services/students/enrollment";
import { authorizeCentreRelease } from "@/services/release/release-orchestrator";
import { deriveCentreReleaseKey } from "@/services/crypto/paper-package";
import { resolveTtaKeys } from "@/services/time-authority/tta-service";
import {
  encodeCompactReleasePayload,
  verifyCompactReleasePayload,
} from "@/services/release/compact-payload";

async function main() {
  console.log("=== GHOST PAPER Unified National Examination E2E Verification ===");

  // 1. Verify 500 centres with 400 ONLINE and 100 OFFLINE (and explicit connectivity source)
  const connStats = await getConnectivityStats();
  assert.equal(connStats.total, 500, "Expected 500 centres");
  assert.equal(connStats.online, 400, "Expected 400 connected centres");
  assert.equal(connStats.offline, 100, "Expected 100 disconnected centres");
  console.log("1. Connectivity verified (single pool of 500 centres):", connStats);

  // 2. Verify ONE exam auto-assigns all 500 centres and keeps online & offline centres enrolled in same examId
  const trustee = await prisma.user.findFirstOrThrow({
    where: { role: "TRUSTEE", status: "ACTIVE" },
  });
  const activeCentres = await prisma.centre.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, code: true, connectivityStatus: true },
  });
  assert.equal(activeCentres.length, 500);

  const onlineCentre = activeCentres.find((c) => c.connectivityStatus === "ONLINE");
  const offlineCentre = activeCentres.find((c) => c.connectivityStatus === "OFFLINE");
  assert.ok(onlineCentre && offlineCentre, "Need one connected and one disconnected centre");

  const now = new Date();
  const tempExam = await prisma.exam.create({
    data: {
      name: `Unified 25th Verification (${Date.now()})`,
      deliveryMode: "PHYSICAL",
      releaseTime: new Date(now.getTime() + 4 * 3600_000),
      startTime: new Date(now.getTime() + 4.5 * 3600_000),
      endTime: new Date(now.getTime() + 7.5 * 3600_000),
      status: "SCHEDULED",
      createdBy: trustee.id,
    },
  });

  const tempStudents: string[] = [];
  try {
    await prisma.examCentre.createMany({
      data: activeCentres.map((c) => ({ examId: tempExam.id, centreId: c.id })),
    });
    const examCentresCount = await prisma.examCentre.count({
      where: { examId: tempExam.id },
    });
    assert.equal(examCentresCount, 500, "Unified exam must bind all 500 centres");

    const snap = await captureReleaseConnectivitySnapshot(tempExam.id, "unified-e2e-check");
    assert.equal(snap.total, 500);
    assert.equal(snap.online, 400);
    assert.equal(snap.offline, 100);

    // Enrol one student at a connected centre and one at a disconnected centre under the SAME examId
    const s1 = await prisma.user.create({
      data: {
        name: "Unified Student Connected",
        email: `unified-s1-${Date.now()}@test.local`,
        role: "STUDENT",
        status: "ACTIVE",
        studentProfile: {
          create: {
            fullName: "Unified Student Connected",
            registrationCode: `UNI-ON-${Date.now()}`,
            profileCompleted: true,
          },
        },
      },
    });
    const s2 = await prisma.user.create({
      data: {
        name: "Unified Student Disconnected",
        email: `unified-s2-${Date.now()}@test.local`,
        role: "STUDENT",
        status: "ACTIVE",
        studentProfile: {
          create: {
            fullName: "Unified Student Disconnected",
            registrationCode: `UNI-OFF-${Date.now()}`,
            profileCompleted: true,
          },
        },
      },
    });
    tempStudents.push(s1.id, s2.id);

    const e1 = await enrollStudentInExam({
      studentUserId: s1.id,
      examId: tempExam.id,
      preferredCentreId: onlineCentre.id,
    });
    const e2 = await enrollStudentInExam({
      studentUserId: s2.id,
      examId: tempExam.id,
      preferredCentreId: offlineCentre.id,
    });
    assert.equal(e1.examId, tempExam.id);
    assert.equal(e2.examId, tempExam.id);
    assert.equal(e1.deliveryMode, e2.deliveryMode, "Connectivity must not force separate exam/delivery");
    console.log("2. Unified exam creation + 500-centre assignment + connectivity-independent enrolment passed.");
  } finally {
    await prisma.exam.delete({ where: { id: tempExam.id } }).catch(() => undefined);
    if (tempStudents.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: tempStudents } } }).catch(() => undefined);
    }
  }

  // 3. Verify a 500-paper committed national exam enforces unified fairness + commitment + dual-channel release
  const frozenExam =
    (await prisma.exam.findFirst({
      where: {
        status: { in: ["DISTRIBUTED", "RELEASED", "ENCRYPTED", "FROZEN"] },
        assignmentCommitment: { isNot: null },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, status: true, releaseTime: true },
    })) ??
    (await prisma.exam.findFirstOrThrow({
      where: {
        assignmentCommitment: { isNot: null },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, status: true, releaseTime: true },
    }));

  const [paperCount, pkgCount, distCount, commitmentCheck] = await Promise.all([
    prisma.paper.count({ where: { examId: frozenExam.id } }),
    prisma.encryptedPaperPackage.count({ where: { examId: frozenExam.id } }),
    prisma.paperDistribution.count({ where: { examId: frozenExam.id } }),
    verifyExamCommitment(frozenExam.id),
  ]);
  assert.equal(paperCount, 500, "Single exam must have 500 distinct paper variants");
  assert.equal(commitmentCheck.verified, true, "Single unified commitment must verify across all 500 centres");
  if (["ENCRYPTED", "DISTRIBUTED", "RELEASED"].includes(frozenExam.status)) {
    assert.equal(pkgCount, 500, "Single exam must encrypt all 500 papers");
  }
  if (["DISTRIBUTED", "RELEASED"].includes(frozenExam.status)) {
    assert.equal(distCount, 500, "Single exam must distribute to all 500 centres");
  }

  const validation = await validateExamPaperBatchIndependently(frozenExam.id);
  assert.equal(validation.passed, true, "All 500 papers must pass unified validation + <=0.5 fairness spread");
  assert.equal(validation.fairness?.passed, true, "Unified fairness must pass across all 500 papers");

  // Confirm premature release fails closed when prerequisites are missing
  const [onlineOp, offlineOp] = await Promise.all([
    prisma.user.findFirstOrThrow({ where: { centreId: onlineCentre.id, role: "CENTRE_OPERATOR" } }),
    prisma.user.findFirstOrThrow({ where: { centreId: offlineCentre.id, role: "CENTRE_OPERATOR" } }),
  ]);
  const early = new Date(frozenExam.releaseTime.getTime() - 600_000);
  for (const [ctrId, opId] of [
    [onlineCentre.id, onlineOp.id],
    [offlineCentre.id, offlineOp.id],
  ]) {
    let blockedEarly = false;
    try {
      await authorizeCentreRelease({
        examId: frozenExam.id,
        centreId: ctrId,
        actorId: opId,
        nowOverrideForTest: early,
      });
    } catch {
      blockedEarly = true;
    }
    assert.equal(blockedEarly, true, "Premature release before T must fail closed");
  }

  // Verify unified dual-channel release payload derivation & <=200B offline compact token bound to SAME examId + commitmentHash
  const tta = resolveTtaKeys();
  const sampleKTrustee = crypto.randomBytes(32);
  const sampleKTime = crypto.randomBytes(32);
  const kOnline = deriveCentreReleaseKey({
    kTrustee: sampleKTrustee,
    kTime: sampleKTime,
    commitmentHash: commitmentCheck.commitmentHash!,
    examId: frozenExam.id,
    centreId: onlineCentre.id,
  });
  const kOffline = deriveCentreReleaseKey({
    kTrustee: sampleKTrustee,
    kTime: sampleKTime,
    commitmentHash: commitmentCheck.commitmentHash!,
    examId: frozenExam.id,
    centreId: offlineCentre.id,
  });
  assert.notEqual(kOnline.toString("hex"), kOffline.toString("hex"));

  const offlinePayload = encodeCompactReleasePayload({
    examId: frozenExam.id,
    centreId: offlineCentre.id,
    packageVersion: 1,
    kReleaseCentre: kOffline,
  });
  assert.equal(offlinePayload.metrics.within200ByteLimit, true);
  assert.ok(offlinePayload.metrics.totalTransmittedBytes <= 200);
  const verifiedOfflineCompact = verifyCompactReleasePayload({
    payload: offlinePayload.smsFramed,
    examId: frozenExam.id,
    centreId: offlineCentre.id,
    packageVersion: 1,
    releaseAuthorityPublicKeyPem: tta.signingPublicKeyPem,
  });
  assert.equal(verifiedOfflineCompact.valid, true);

  // If live exam is already DISTRIBUTED/RELEASED with >=3 approvals, also verify live authorizeCentreRelease on both channels
  const approvalCount = await prisma.releaseApproval.count({
    where: { examId: frozenExam.id, revokedAt: null },
  });
  if (["DISTRIBUTED", "RELEASED"].includes(frozenExam.status) && approvalCount >= 3) {
    const afterT = new Date(frozenExam.releaseTime.getTime() + 1000);
    const [relOn, relOff] = await Promise.all([
      authorizeCentreRelease({
        examId: frozenExam.id,
        centreId: onlineCentre.id,
        actorId: onlineOp.id,
        nowOverrideForTest: afterT,
      }),
      authorizeCentreRelease({
        examId: frozenExam.id,
        centreId: offlineCentre.id,
        actorId: offlineOp.id,
        nowOverrideForTest: afterT,
      }),
    ]);
    assert.equal(relOn.examId, frozenExam.id);
    assert.equal(relOff.examId, frozenExam.id);
    assert.equal(relOn.channel, "ONLINE_API");
    assert.equal(relOff.channel, "OFFLINE_SMS_COMPACT");
  }

  console.log("3. Unified 500-paper fairness, commitment & dual-channel release verified:", {
    examId: frozenExam.id,
    status: frozenExam.status,
    paperCount,
    commitmentVerified: commitmentCheck.verified,
    offlineCompactBytes: offlinePayload.metrics.totalTransmittedBytes,
    spreads: validation.fairness?.metrics.map((m) => ({
      theta: m.abilityLevel,
      spread: m.scoreSpread,
      passed: m.passed,
    })),
  });
}

main()
  .catch((err) => {
    console.error("Unified E2E failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
