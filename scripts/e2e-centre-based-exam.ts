import { randomBytes } from "node:crypto";
import "dotenv/config";
import assert from "node:assert/strict";
import { prisma } from "@/lib/db/prisma";
import { runDueGenerationJobs, scheduleExamGeneration } from "@/services/scheduler/generation-scheduler";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";
import {
  deriveDevCentreKeypair,
  provisionDevCentreCredentials,
} from "@/services/credentials/centre-credentials";
import {
  acknowledgeCentrePackage,
  getCentrePackageForDownload,
} from "@/services/distribution/distribution-service";
import { submitTrusteeApproval } from "@/services/release/trustee-approval";
import { authorizeCentreRelease, recordCentreReleaseReceipt } from "@/services/release/release-orchestrator";
import { publishExamResults } from "@/services/evaluation/publication";
import {
  deriveDevWorkstationSecret,
  EXPECTED_TOTAL_WORKSTATIONS,
} from "@/services/workstations/workstation-service";
import {
  exportCentreScopedPreDistributionBundle,
  importCandidateRoster,
  reassignCandidateSeat,
} from "@/services/candidates/roster-service";
import { lookupPublishedCandidateResult } from "@/services/terminal/terminal-engine";
import {
  createLocalCentreHttpServer,
  LocalCentreRuntimeEngine,
} from "@/services/centre-runtime/local-lan-server";
import { createCentreSyncTick } from "@/services/centre-runtime/central-sync";
import { ingestCentreSyncBundle } from "@/services/centre-runtime/sync-service";

async function main() {
  if (process.env.CENTRE_E2E_ISOLATED !== "1") {
    throw new Error("Run only against an isolated synthetic fixture database with CENTRE_E2E_ISOLATED=1");
  }
  console.log("=== GHOST PAPER Full 24-Step Centre-Based Digital Exam E2E ===");

  // 1-2. Verify 500 centres (400 connected / 100 disconnected) & 25,000 workstations
  const [centres, wsCount] = await Promise.all([
    prisma.centre.findMany({
      where: { status: "ACTIVE" },
      orderBy: { code: "asc" },
      select: { id: true, code: true, connectivityStatus: true },
    }),
    prisma.workstation.count({ where: { registrationStatus: "REGISTERED" } }),
  ]);
  assert.equal(centres.length, 500);
  assert.equal(wsCount, EXPECTED_TOTAL_WORKSTATIONS);
  const onlineCentre = centres.find((c) => c.connectivityStatus === "ONLINE");
  const offlineCentre = centres.find((c) => c.connectivityStatus === "OFFLINE");
  assert.ok(onlineCentre && offlineCentre, "Need one connected and one disconnected centre");

  await provisionDevCentreCredentials("E2E_CENTRE_BASED");

  const trustees = await prisma.user.findMany({
    where: { role: "TRUSTEE", status: "ACTIVE" },
    orderBy: { name: "asc" },
  });
  assert.ok(trustees.length >= 3, "Need at least 3 active trustees");
  const [onlineOp, offlineOp] = await Promise.all([
    prisma.user.findFirstOrThrow({ where: { centreId: onlineCentre.id, role: "CENTRE_OPERATOR" } }),
    prisma.user.findFirstOrThrow({ where: { centreId: offlineCentre.id, role: "CENTRE_OPERATOR" } }),
  ]);

  // Set realistic 09:00 release, 09:30 start, 12:30 end relative to synthetic simulated test timestamps
  const baseDay = new Date();
  const releaseTime = new Date(baseDay.getTime() + 2 * 3600_000);
  const startTime = new Date(releaseTime.getTime() + 30 * 60_000);
  const endTime = new Date(startTime.getTime() + 180 * 60_000);

  const exam = await prisma.exam.create({
    data: {
      name: `National Centre-Based Exam E2E (${Date.now()})`,
      deliveryMode: "DIGITAL",
      releaseTime,
      startTime,
      endTime,
      durationMinutes: 180,
      seatsPerCentre: 50,
      totalSeats: 25_000,
      status: "DRAFT",
      createdBy: trustees[0].id,
    },
  });

  try {
    // Assign all 500 centres
    await prisma.examCentre.createMany({
      data: centres.map((c) => ({ examId: exam.id, centreId: c.id })),
    });

    // Import candidates for connected centre and disconnected centre (and verify >50 rejection!)
    const rosterRows = [
      {
        rollNumber: `ON-${exam.id.slice(-5)}-1`,
        fullName: "Aarav Mehta",
        centreCode: onlineCentre.code,
        seatNumber: 1,
      },
      {
        rollNumber: `ON-${exam.id.slice(-5)}-2`,
        fullName: "Synthetic Candidate Two",
        centreCode: onlineCentre.code,
        seatNumber: 2,
      },
      {
        rollNumber: `OFF-${exam.id.slice(-5)}-1`,
        fullName: "Diya Menon",
        centreCode: offlineCentre.code,
        seatNumber: 1,
      },
      {
        rollNumber: `OFF-${exam.id.slice(-5)}-2`,
        fullName: "Kabir Rao",
        centreCode: offlineCentre.code,
        seatNumber: 2,
      },
      {
        rollNumber: `BAD-${exam.id.slice(-5)}-51`,
        fullName: "Overflow Seat",
        centreCode: onlineCentre.code,
        seatNumber: 51,
      },
    ];
    const rosterRes = await importCandidateRoster({
      examId: exam.id,
      rows: rosterRows,
      actorId: trustees[0].id,
    });
    assert.equal(rosterRes.importedCount, 4);
    assert.equal(rosterRes.rejectedCount, 1);

    const lookupCodeMap = new Map(
      rosterRes.issuedCredentials.map((c) => [c.rollNumber, c.resultLookupCode])
    );

    // Run the same durable preparation job as the supervised worker.
    const scheduledFor = new Date(Date.now() + 2_000);
    await scheduleExamGeneration({
      examId: exam.id,
      scheduledFor,
      actorId: trustees[0].id,
      actorRole: "TRUSTEE",
      seed: `e2e-centre-${exam.id}`,
    });
    assert.equal((await runDueGenerationJobs({ examId: exam.id })).processed, 0);
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, scheduledFor.getTime() - Date.now()) + 50));
    const preparationStart = performance.now();
    const preparation = await runDueGenerationJobs({ examId: exam.id });
    const generationDurationMs = Math.round(performance.now() - preparationStart);
    assert.equal(preparation.results[0]?.finalExamStatus, "DISTRIBUTED", preparation.results[0]?.error);
    assert.equal(await prisma.encryptedPaperPackage.count({ where: { examId: exam.id } }), 500);
    assert.equal(await prisma.paper.count({ where: { examId: exam.id } }), 500);
    const val = await validateExamPaperBatchIndependently(exam.id);
    assert.equal(val.passed, true);
    const freezeRes = await prisma.assignmentCommitment.findUniqueOrThrow({ where: { examId: exam.id } });
    const fairness = await prisma.fairnessReport.findMany({
      where: { examId: exam.id },
      select: { abilityLevel: true, scoreSpread: true },
      orderBy: { abilityLevel: "asc" },
    });
    console.log("Scheduled preparation verified:", { generationDurationMs, fairness });

    // Connected centre downloads package & disconnected centre exports strictly scoped bundle BEFORE connectivity loss
    await getCentrePackageForDownload({
      examId: exam.id,
      centreId: onlineCentre.id,
      actorId: onlineOp.id,
    });
    // Controlled seat reassignment test on offline candidate #2 before start
    const offCand2 = await prisma.examCandidate.findFirstOrThrow({
      where: { examId: exam.id, centreId: offlineCentre.id, seatNumber: 2 },
    });
    await reassignCandidateSeat({
      examId: exam.id,
      centreId: offlineCentre.id,
      candidateId: offCand2.id,
      targetSeatNumber: 12,
      actorId: offlineOp.id,
      reason: "Hardware mouse replacement at seat 2",
    });

    const onlineBundle = await exportCentreScopedPreDistributionBundle({
      examId: exam.id,
      centreId: onlineCentre.id,
      actorId: onlineOp.id,
    });
    const offlineBundle = await exportCentreScopedPreDistributionBundle({
      examId: exam.id,
      centreId: offlineCentre.id,
      actorId: offlineOp.id,
    });
    assert.equal(offlineBundle.candidates.length, 2, "Bundle must scope ONLY to offline centre candidates");
    assert.equal(offlineBundle.workstations.length, 50, "Bundle must include 50 centre workstations");

    // 8. Premature release rejected before 3 approvals and before T
    let blockedEarly = false;
    try {
      await authorizeCentreRelease({
        examId: exam.id,
        centreId: onlineCentre.id,
        actorId: onlineOp.id,
        nowOverrideForTest: new Date(releaseTime.getTime() - 600_000),
      });
    } catch {
      blockedEarly = true;
    }
    assert.equal(blockedEarly, true);

    // 9-13. 3-of-5 trustee approvals + release at T (connected ONLINE_API + disconnected OFFLINE_SMS_COMPACT)
    for (let i = 0; i < 3; i++) {
      await submitTrusteeApproval({
        examId: exam.id,
        trusteeId: trustees[i].id,
        commitmentHash: freezeRes.commitmentHash,
      });
    }
    const atRelease = new Date(releaseTime.getTime() + 1000);
    await assert.rejects(() => authorizeCentreRelease({
      examId: exam.id,
      centreId: onlineCentre.id,
      actorId: onlineOp.id,
      channel: "ONLINE_API",
      nowOverrideForTest: new Date(releaseTime.getTime() - 1_000),
    }));
    const relOffline = await authorizeCentreRelease({
      examId: exam.id,
      centreId: offlineCentre.id,
      actorId: offlineOp.id,
      channel: "OFFLINE_SMS_COMPACT",
      nowOverrideForTest: atRelease,
    });
    assert.equal(relOffline.channel, "OFFLINE_SMS_COMPACT");
    assert.ok(relOffline.metrics.totalTransmittedBytes <= 200);

    const onCand = onlineBundle.candidates[0];
    let connectedClock = atRelease;
    const connectedRuntime = new LocalCentreRuntimeEngine({
      bundle: onlineBundle,
      nowProvider: () => connectedClock,
    });
    const onlineScope = { examId: exam.id, centreId: onlineCentre.id, actorId: onlineOp.id };
    let connectedSync: Awaited<ReturnType<typeof ingestCentreSyncBundle>> | undefined;
    const syncTick = createCentreSyncTick({
      engine: connectedRuntime,
      centrePrivateKeyPem: deriveDevCentreKeypair(onlineCentre.code, 1).privateKeyPem,
      centreId: onlineCentre.id,
      examId: exam.id,
      releaseTimeIso: onlineBundle.exam.releaseTimeIso,
      packageId: onlineBundle.encryptedPackage.id,
      async request(url, body) {
        if (url.endsWith("/heartbeat")) return { id: onlineCentre.id };
        if (url.endsWith("/acknowledge")) {
          return acknowledgeCentrePackage({ ...onlineScope, ...(body as { verified: boolean; packageId: string }) });
        }
        if (url.includes("/release-readiness/")) return { ready: true };
        if (url.endsWith("/release")) {
          const release = await authorizeCentreRelease({
            ...onlineScope, channel: "ONLINE_API", nowOverrideForTest: connectedClock,
          });
          return { release };
        }
        if (url.includes("/release-receipt/")) {
          return recordCentreReleaseReceipt({
            ...onlineScope, packageId: onlineBundle.encryptedPackage.id, channel: "ONLINE_API", verifiedOffline: false,
          });
        }
        if (url.endsWith("/sync")) {
          connectedSync = await ingestCentreSyncBundle({
            ...onlineScope,
            bundle: body as NonNullable<ReturnType<LocalCentreRuntimeEngine["prepareAutomaticSync"]>>,
          });
          return connectedSync;
        }
        throw new Error(`Unexpected central request ${url}`);
      },
    });
    await syncTick();
    assert.equal(connectedRuntime.getHealth().unlocked, true);
    connectedRuntime.confirmCandidateOnLan({
      candidateId: onCand.id,
      attendanceStatus: "PRESENT",
      operatorId: onlineOp.id,
    });
    const onWsCode = `${onlineCentre.code}-PC-001`;
    const wrongWsCode = `${onlineCentre.code}-PC-002`;
    const identity = { rollNumber: onCand.rollNumber, fullName: onCand.fullName };
    assert.throws(() => connectedRuntime.identifyCandidate({
      ...identity, workstationCode: wrongWsCode, deviceSecret: deriveDevWorkstationSecret(wrongWsCode, 1),
    }));
    const onSession = connectedRuntime.identifyCandidate({
      ...identity, workstationCode: onWsCode, deviceSecret: deriveDevWorkstationSecret(onWsCode, 1),
    });
    assert.throws(() => connectedRuntime.startOrResumeAttempt(onSession.sessionToken), /BEFORE_EXAM_START_TIME/);
    const atStart = new Date(startTime.getTime() + 60_000);
    connectedClock = atStart;
    connectedRuntime.startOrResumeAttempt(onSession.sessionToken, true);
    const connectedSecond = onlineBundle.candidates[1];
    connectedRuntime.confirmCandidateOnLan({
      candidateId: connectedSecond.id, attendanceStatus: "PRESENT", operatorId: onlineOp.id,
    });
    const secondConnectedSession = connectedRuntime.identifyCandidate({
      workstationCode: wrongWsCode,
      deviceSecret: deriveDevWorkstationSecret(wrongWsCode, 1),
      rollNumber: connectedSecond.rollNumber,
      fullName: connectedSecond.fullName,
    });
    connectedRuntime.startOrResumeAttempt(secondConnectedSession.sessionToken);
    assert.equal(connectedRuntime.getAttemptQuestions(secondConnectedSession.sessionToken).questions.length, 90);
    const onQs = connectedRuntime.getAttemptQuestions(onSession.sessionToken);
    assert.equal(onQs.questions.length, 90);
    assert.equal("correctOptionId" in onQs.questions[0], false);
    connectedRuntime.saveAnswer({
      sessionToken: onSession.sessionToken,
      questionId: onQs.questions[0].questionId,
      selectedOption: onQs.questions[0].options[0].id,
      expectedRevision: 0,
    });
    connectedClock = new Date(atStart.getTime() + 120_000);
    assert.equal(connectedRuntime.submitAttempt(onSession.sessionToken).status, "SUBMITTED");
    connectedRuntime.submitAttempt(secondConnectedSession.sessionToken);
    assert.equal(connectedRuntime.prepareAutomaticSync(), null);
    connectedClock = new Date(endTime.getTime() + 1_000);
    const connectedBatch = connectedRuntime.prepareAutomaticSync();
    assert.ok(connectedBatch);
    assert.deepEqual(connectedRuntime.prepareAutomaticSync(), connectedBatch);
    await syncTick();
    assert.equal(connectedSync?.acceptedCount, 2);
    assert.equal(connectedRuntime.prepareAutomaticSync(), null);

    // 14-22 (Disconnected centre): launch REAL local LAN server, unlock with <=200B compact token, answer + submit completely offline, then sync centrally!
    let localNow = atStart;
    const localEngine = new LocalCentreRuntimeEngine({
      bundle: offlineBundle,
      nowProvider: () => localNow,
    });
    const offPriv = deriveDevCentreKeypair(offlineCentre.code, 1);
    const operatorToken = randomBytes(32).toString("hex");
    const operatorHeaders = { "Content-Type": "application/json", Authorization: `Bearer ${operatorToken}` };
    const localServer = createLocalCentreHttpServer(localEngine, { operatorToken, centrePrivateKeyPem: offPriv.privateKeyPem });
    await new Promise<void>((resolve) => localServer.listen(0, "127.0.0.1", resolve));
    const addr = localServer.address();
    assert.ok(addr && typeof addr === "object");
    const lanUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const unlockRes = await fetch(`${lanUrl}/local/operator/unlock`, {
        method: "POST",
        headers: operatorHeaders,
        body: JSON.stringify({
          compactPayload: relOffline.compactPayload,
          channel: "OFFLINE_SMS_COMPACT",
        }),
      });
      assert.equal(unlockRes.status, 200);

      const offCand1 = offlineBundle.candidates.find((c) => c.seatNumber === 1)!;
      await fetch(`${lanUrl}/local/operator/confirm`, {
        method: "POST",
        headers: operatorHeaders,
        body: JSON.stringify({
          candidateId: offCand1.id,
          attendanceStatus: "PRESENT",
          operatorId: offlineOp.id,
        }),
      });

      const offWsCode = `${offlineCentre.code}-PC-001`;
      const idRes = await fetch(`${lanUrl}/local/workstation/identify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workstationCode: offWsCode,
          deviceSecret: deriveDevWorkstationSecret(offWsCode, 1),
          rollNumber: offCand1.rollNumber,
          fullName: offCand1.fullName,
        }),
      });
      assert.equal(idRes.status, 200);
      const idData = await idRes.json();

      const startRes = await fetch(`${lanUrl}/local/workstation/start`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idData.sessionToken}`,
        },
        body: JSON.stringify({ shuffleQuestionOrder: true }),
      });
      assert.equal(startRes.status, 200);

      const secondOfflineCandidate = offlineBundle.candidates.find((candidate) => candidate.seatNumber === 12)!;
      localEngine.confirmCandidateOnLan({
        candidateId: secondOfflineCandidate.id, attendanceStatus: "PRESENT", operatorId: offlineOp.id,
      });
      const secondOfflineCode = `${offlineCentre.code}-PC-012`;
      const secondOfflineSession = localEngine.identifyCandidate({
        workstationCode: secondOfflineCode,
        deviceSecret: deriveDevWorkstationSecret(secondOfflineCode, 1),
        rollNumber: secondOfflineCandidate.rollNumber,
        fullName: secondOfflineCandidate.fullName,
      });
      localEngine.startOrResumeAttempt(secondOfflineSession.sessionToken);
      assert.equal(localEngine.getAttemptQuestions(secondOfflineSession.sessionToken).questions.length, 90);

      const qsRes = await fetch(`${lanUrl}/local/workstation/questions`, {
        headers: { Authorization: `Bearer ${idData.sessionToken}` },
      });
      const qsData = await qsRes.json();
      assert.equal(qsData.questions.length, 90);

      const ansRes = await fetch(`${lanUrl}/local/workstation/answer`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idData.sessionToken}`,
        },
        body: JSON.stringify({
          questionId: qsData.questions[0].questionId,
          selectedOption: qsData.questions[0].options[0].id,
          expectedRevision: 0,
        }),
      });
      assert.equal(ansRes.status, 200);

      localNow = new Date(atStart.getTime() + 180_000);
      const subRes = await fetch(`${lanUrl}/local/workstation/submit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idData.sessionToken}`,
        },
        body: JSON.stringify({}),
      });
      assert.equal(subRes.status, 200);

      localEngine.submitAttempt(secondOfflineSession.sessionToken);
      const expRes = await fetch(`${lanUrl}/local/operator/export-sync`, { headers: operatorHeaders });
      const syncBundle = await expRes.json();

      // Central reconnection sync + replay check
      const sync1 = await ingestCentreSyncBundle({
        examId: exam.id,
        centreId: offlineCentre.id,
        actorId: offlineOp.id,
        bundle: syncBundle,
      });
      assert.equal(sync1.acceptedCount, 2);
      assert.equal(sync1.evaluatedCount, 2);

      const syncReplay = await ingestCentreSyncBundle({
        examId: exam.id,
        centreId: offlineCentre.id,
        actorId: offlineOp.id,
        bundle: syncBundle,
      });
      assert.equal(syncReplay.duplicateBatch, true);

      // Conflict detection check (different batchId trying to overwrite existing candidate submission)
      const conflictingBatch = {
        ...syncBundle,
        batchId: `${syncBundle.batchId}-conflict`,
        attempts: structuredClone(syncBundle.attempts),
      };
      const conflictingAnswer = Object.values(
        conflictingBatch.attempts[0].answers as Record<string, { selectedOption: string }>
      )[0];
      conflictingAnswer.selectedOption = "";
      const { computeSyncBundleHash } = await import("@/services/centre-runtime/local-lan-server");
      const { payloadHash: _drop, ...core } = conflictingBatch;
      void _drop;
      conflictingBatch.payloadHash = computeSyncBundleHash(core);
      const syncConflict = await ingestCentreSyncBundle({
        examId: exam.id,
        centreId: offlineCentre.id,
        actorId: offlineOp.id,
        bundle: conflictingBatch,
      });
      assert.equal(syncConflict.conflictCount, 1, "Conflicting re-upload must flag rather than overwrite");
    } finally {
      localServer.close();
    }

    // 23-24. Trustees publish evaluated results & verified candidate lookup works (rejects bad lookup code!)
    const pub = await publishExamResults({ examId: exam.id, actorId: trustees[0].id });
    assert.equal(pub.candidateResultsPublished, 4);

    const onRoll = onCand.rollNumber;
    const goodResult = await lookupPublishedCandidateResult({
      examId: exam.id,
      rollNumber: onRoll,
      lookupCode: lookupCodeMap.get(onRoll)!,
    });
    assert.equal(goodResult.rollNumber, onRoll);

    let badLookupDenied = false;
    try {
      await lookupPublishedCandidateResult({
        examId: exam.id,
        rollNumber: onRoll,
        lookupCode: "WRONGCODE",
      });
    } catch {
      badLookupDenied = true;
    }
    assert.equal(badLookupDenied, true);

    console.log("Centre service integration passed (simulated external connectivity):", {
      examId: exam.id,
      centres: 500,
      workstations: wsCount,
      offlineCompactBytes: relOffline.metrics.totalTransmittedBytes,
      publishedCount: pub.candidateResultsPublished,
    });
  } finally {
    await prisma.exam.delete({ where: { id: exam.id } }).catch(() => undefined);
    await prisma.workstation
      .updateMany({
        where: { centreId: { in: [onlineCentre.id, offlineCentre.id] } },
        data: { operationalStatus: "AWAITING_CANDIDATE", currentExamId: null },
      })
      .catch(() => undefined);
  }
}

main()
  .catch((err) => {
    console.error("Centre-based E2E failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
