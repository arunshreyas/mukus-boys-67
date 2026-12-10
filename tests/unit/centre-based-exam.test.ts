import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  deriveDevWorkstationSecret,
  formatWorkstationCode,
  hashWorkstationSecret,
  verifyWorkstationSecret,
} from "../../services/workstations/workstation-service";
import { parseCandidateRosterCsv } from "../../services/candidates/roster-service";
import {
  buildShuffledQuestionOrder,
  signWorkstationSessionToken,
  verifyWorkstationSessionToken,
} from "../../services/terminal/terminal-engine";
import {
  createLocalCentreHttpServer,
  LocalCentreRuntimeEngine,
  type CentrePreDistributionBundle,
} from "../../services/centre-runtime/local-lan-server";
import { encodeCompactReleasePayload } from "../../services/release/compact-payload";
import { resolveTtaKeys } from "../../services/time-authority/tta-service";
import {
  deriveCentreReleaseKey,
  derivePaperContentKey,
  buildPackageAad,
} from "../../services/crypto/paper-package";

test("workstations derive unique per-device secrets (never a shared password across 50 PCs)", () => {
  const c1 = formatWorkstationCode("CTR-001", 1);
  const c2 = formatWorkstationCode("CTR-001", 50);
  assert.equal(c1, "CTR-001-PC-001");
  assert.equal(c2, "CTR-001-PC-050");

  const s1 = deriveDevWorkstationSecret(c1, 1);
  const s2 = deriveDevWorkstationSecret(c2, 1);
  assert.notEqual(s1, s2);

  const h1 = hashWorkstationSecret(s1);
  assert.equal(verifyWorkstationSecret(s1, h1), true);
  assert.equal(verifyWorkstationSecret(s2, h1), false);
});

test("candidate CSV parser rejects invalid seat > 50 and validates headers", () => {
  const csv = [
    "rollNumber,fullName,centreCode,seatNumber",
    "R001,Candidate One,CTR-001,1",
    "R002,Candidate Bad Seat,CTR-001,51",
  ].join("\n");
  const parsed = parseCandidateRosterCsv(csv);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.parseErrors.length, 1);
  assert.match(parsed.parseErrors[0].message, /1\.\.50/);
});

test("workstation session token signing rejects tampering and question shuffle preserves exact 90 IDs", () => {
  const token = signWorkstationSessionToken({
    candidateId: "cand-1",
    examId: "exam-1",
    centreId: "ctr-1",
    workstationId: "ws-1",
    workstationCode: "CTR-001-PC-001",
    seatNumber: 1,
    rollNumber: "R001",
  });
  const verified = verifyWorkstationSessionToken(token);
  assert.equal(verified.candidateId, "cand-1");
  assert.throws(() => verifyWorkstationSessionToken(`${token.slice(0, -4)}XXXX`));

  const ids = Array.from({ length: 90 }, (_, i) => `q-${i + 1}`);
  const shuffled = buildShuffledQuestionOrder(ids, "cand-1", "exam-1");
  assert.equal(shuffled.length, 90);
  assert.deepEqual([...shuffled].sort(), [...ids].sort());
});

test("LocalCentreRuntimeEngine unlocks via <=200B GP1 token, enforces release vs start time, persists answers across restart, and exports SyncBundle", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gp-local-rt-"));
  const statePath = path.join(tmpDir, "runtime.json");

  try {
    const examId = "exam-local-rt-1";
    const centreId = "ctr-local-1";
    const centreCode = "CTR-401";
    const paperId = "paper-401";
    const commitmentHash = crypto.createHash("sha256").update("manifest-401").digest("hex");

    const centreKeys = crypto.generateKeyPairSync("x25519");
    const ephKeys = crypto.generateKeyPairSync("x25519");
    const tta = resolveTtaKeys();

    const kTrustee = crypto.randomBytes(32);
    const kTime = crypto.randomBytes(32);
    const kReleaseCentre = deriveCentreReleaseKey({
      kTrustee,
      kTime,
      commitmentHash,
      examId,
      centreId,
    });
    const sharedSecret = crypto.diffieHellman({
      privateKey: ephKeys.privateKey,
      publicKey: centreKeys.publicKey,
    });
    const kPaper = derivePaperContentKey({
      kReleaseCentre,
      ecdhSharedSecret: sharedSecret,
      commitmentHash,
      paperId,
      packageVersion: 1,
    });

    const plaintextPaper = {
      formatVersion: "gp-paper-payload-v1",
      examId,
      examName: "National Centre Exam",
      centreId,
      centreCode,
      paperId,
      setName: "SET-401",
      packageVersion: 1,
      durationMinutes: 180,
      releaseTimeIso: "2026-12-25T09:00:00.000Z",
      startTimeIso: "2026-12-25T09:30:00.000Z",
      instructions: ["No external network required"],
      questionCount: 2,
      questions: [
        {
          id: "q-1",
          version: 1,
          position: 1,
          topicCode: "BIO-01",
          subject: "Biology",
          blocks: [{ type: "TEXT", text: "What is ATP?" }],
          options: [
            { id: "A", blocks: [{ type: "TEXT", text: "Energy currency" }] },
            { id: "B", blocks: [{ type: "TEXT", text: "Lipid" }] },
          ],
          hasImages: false,
          hasMathML: false,
          hasHtml: false,
        },
        {
          id: "q-2",
          version: 1,
          position: 2,
          topicCode: "BIO-02",
          subject: "Biology",
          blocks: [{ type: "TEXT", text: "Cell powerhouse?" }],
          options: [
            { id: "A", blocks: [{ type: "TEXT", text: "Mitochondria" }] },
            { id: "B", blocks: [{ type: "TEXT", text: "Golgi" }] },
          ],
          hasImages: false,
          hasMathML: false,
          hasHtml: false,
        },
      ],
    };

    const iv = crypto.randomBytes(12);
    const aad = buildPackageAad({
      examId,
      centreId,
      paperId,
      packageVersion: 1,
      commitmentHash,
    });
    const cipher = crypto.createCipheriv("aes-256-gcm", kPaper, iv);
    cipher.setAAD(Buffer.from(aad, "utf8"));
    const ct = Buffer.concat([
      cipher.update(JSON.stringify(plaintextPaper), "utf8"),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    const ciphertextBase64 = ct.toString("base64");
    const ciphertextSha256 = crypto.createHash("sha256").update(ct).digest("hex");

    const packageKeys = crypto.generateKeyPairSync("ed25519");
    const packageSigningPublicKeyPem = packageKeys.publicKey.export({ type: "spki", format: "pem" }).toString();
    const ephemeralPublicKeyPem = ephKeys.publicKey.export({ type: "spki", format: "pem" }).toString();
    const manifest = {
      manifestVersion: "gp-pkg-manifest-v1",
      protocolVersion: "gp-release-v1",
      examId,
      centreId,
      paperId,
      packageVersion: 1,
      commitmentHash,
      algorithm: "AES-256-GCM",
      keyExchangeAlgorithm: "X25519-HKDF-SHA256",
      ciphertextSha256,
      assetHashes: {},
      centrePublicKeyFingerprint: "test-centre-fingerprint",
      ephemeralPublicKeyPem,
      releaseAuthorityPublicKeyPem: tta.signingPublicKeyPem,
      releaseAuthorityFingerprint: "test-authority-fingerprint",
    };
    const manifestHash = crypto.createHash("sha256").update(JSON.stringify(manifest)).digest("hex");
    const manifestSignature = crypto.sign(null, Buffer.from(manifestHash, "hex"), packageKeys.privateKey).toString("base64");
    const publicKeyFingerprint = crypto.createHash("sha256").update(packageSigningPublicKeyPem).digest("hex");

    const wsSecret = deriveDevWorkstationSecret("CTR-401-PC-001", 1);
    const bundle: CentrePreDistributionBundle = {
      bundleVersion: "gp-centre-bundle-v1",
      exportedAtIso: "2026-12-25T08:00:00.000Z",
      exam: {
        id: examId,
        name: "National Centre Exam",
        releaseTimeIso: "2026-12-25T09:00:00.000Z",
        startTimeIso: "2026-12-25T09:30:00.000Z",
        endTimeIso: "2026-12-25T12:30:00.000Z",
        durationMinutes: 180,
        questionCount: 2,
        status: "DISTRIBUTED",
      },
      centre: {
        id: centreId,
        code: centreCode,
        name: "Offline Centre 401",
        registeredLocation: "Zone-4",
        keyVersion: 1,
      },
      encryptedPackage: {
        id: "pkg-401",
        examId,
        centreId,
        paperId,
        packageVersion: 1,
        algorithm: "AES-256-GCM",
        protocolVersion: "gp-release-v1",
        ephemeralPublicKeyPem: ephKeys.publicKey
          .export({ type: "spki", format: "pem" })
          .toString(),
        ivBase64: iv.toString("base64"),
        authTagBase64: tag.toString("base64"),
        aad,
        ciphertextBase64,
        ciphertextSha256,
        manifestJson: manifest,
        manifestHash,
        manifestSignature,
        publicKeyFingerprint,
        commitmentHash,
      },
      workstations: [
        {
          id: "ws-401-1",
          code: "CTR-401-PC-001",
          seatNumber: 1,
          credentialHash: hashWorkstationSecret(wsSecret),
          credentialKeyId: "k1",
          credentialVersion: 1,
          registrationStatus: "REGISTERED",
        },
      ],
      candidates: [
        {
          id: "cand-401-1",
          rollNumber: "ROLL-401",
          fullName: "Meera Nair",
          seatNumber: 1,
          workstationId: "ws-401-1",
          paperId,
          eligibilityStatus: "ELIGIBLE",
          attendanceStatus: "PENDING",
          operatorConfirmedAt: null,
        },
      ],
    };

    const compact = encodeCompactReleasePayload({
      examId,
      centreId,
      packageVersion: 1,
      kReleaseCentre,
    });
    assert.ok(compact.metrics.totalTransmittedBytes <= 200);

    // Clock at 09:05 (after paper release, BEFORE 09:30 startTime)
    let simNow = new Date("2026-12-25T09:05:00.000Z");
    const engine1 = new LocalCentreRuntimeEngine({
      bundle,
      stateFilePath: statePath,
      packageSigningPublicKeyPem,
      nowProvider: () => simNow,
    });

    const centrePrivPem = centreKeys.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString();
    const unlocked = engine1.unlockWithReleasePayload({
      compactPayload: compact.smsFramed,
      centrePrivateKeyPem: centrePrivPem,
    });
    assert.equal(unlocked.unlocked, true);

    const browserDevice = engine1.registerBrowserDevice("CTR-401-PC-001", wsSecret);
    assert.equal(engine1.getDeviceReadiness(browserDevice).seatNumber, 1);
    assert.throws(() => engine1.getDeviceReadiness(browserDevice + "tampered"));
    assert.throws(() => engine1.identifyCandidate({
      workstationCode: "",
      deviceSecret: "",
      browserDeviceToken: browserDevice,
      rollNumber: "ROLL-401",
      fullName: "Meera Nair",
    }), /confirm attendance/);

    // Operator confirms candidate
    engine1.confirmCandidateOnLan({
      candidateId: "cand-401-1",
      attendanceStatus: "PRESENT",
      operatorId: "op-401",
    });

    // Wrong device secret fails
    assert.throws(() =>
      engine1.identifyCandidate({
        workstationCode: "CTR-401-PC-001",
        deviceSecret: "wrong-secret",
        rollNumber: "ROLL-401",
        fullName: "Meera Nair",
      })
    );

    const ident = engine1.identifyCandidate({
      workstationCode: "CTR-401-PC-001",
      deviceSecret: wsSecret,
      rollNumber: "ROLL-401",
      fullName: "Meera Nair",
    });

    // Cannot start answering before 09:30 even though paper unlocked at 09:00!
    assert.throws(
      () => engine1.startOrResumeAttempt(ident.sessionToken),
      /BEFORE_EXAM_START_TIME/
    );

    // Advance clock to 09:31 AM -> candidate can begin on LAN HTTP server
    simNow = new Date("2026-12-25T09:31:00.000Z");
    const server = createLocalCentreHttpServer(engine1);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const operatorRes = await fetch(`${baseUrl}/local/operator/status`);
      assert.equal(operatorRes.status, 401);
      const noSessionRes = await fetch(`${baseUrl}/local/workstation/questions`, {
        headers: { Authorization: "Bearer invalid" },
      });
      assert.equal(noSessionRes.status, 401);
      const startRes = await fetch(`${baseUrl}/local/workstation/start`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ident.sessionToken}`,
        },
        body: JSON.stringify({ shuffleQuestionOrder: true }),
      });
      assert.equal(startRes.status, 200);

      const qRes = await fetch(`${baseUrl}/local/workstation/questions`, {
        headers: { Authorization: `Bearer ${ident.sessionToken}` },
      });
      const qData = await qRes.json();
      assert.equal(qData.questions.length, 2);
      assert.equal("correctOptionId" in qData.questions[0], false);

      const ansRes = await fetch(`${baseUrl}/local/workstation/answer`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ident.sessionToken}`,
        },
        body: JSON.stringify({
          questionId: "q-1",
          selectedOption: "A",
          expectedRevision: 0,
        }),
      });
      assert.equal(ansRes.status, 200);
      const replay = engine1.saveAnswer({ sessionToken: ident.sessionToken, questionId: "q-1", selectedOption: "A", expectedRevision: 0 });
      assert.equal(replay.revision, 1);

      const backup = statePath + ".backup";
      fs.renameSync(statePath, backup);
      fs.mkdirSync(statePath);
      try {
        assert.throws(() => engine1.saveAnswer({
          sessionToken: ident.sessionToken, questionId: "q-1", selectedOption: "B", expectedRevision: 1,
        }), /Answer is pending/);
        assert.equal(engine1.getAttemptQuestions(ident.sessionToken).questions.find((question) => question.questionId === "q-1")?.savedAnswer, "A");
      } finally {
        fs.rmdirSync(statePath);
        fs.renameSync(backup, statePath);
      }
    } finally {
      server.close();
    }

    // Simulate runtime restart recovery from disk
    const engine2 = new LocalCentreRuntimeEngine({
      bundle,
      stateFilePath: statePath,
      packageSigningPublicKeyPem,
      nowProvider: () => simNow,
    });
    engine2.unlockWithReleasePayload({
      compactPayload: compact.smsFramed,
      centrePrivateKeyPem: centrePrivPem,
    });
    const resumed = engine2.identifyCandidate({
      workstationCode: "CTR-401-PC-001",
      deviceSecret: wsSecret,
      rollNumber: "ROLL-401",
      fullName: "Meera Nair",
    });
    const recoveredQ = engine2.getAttemptQuestions(resumed.sessionToken);
    const savedQ1 = recoveredQ.questions.find((q) => q.questionId === "q-1");
    assert.equal(savedQ1?.savedAnswer, "A");

    const sub = engine2.submitAttempt(resumed.sessionToken);
    assert.equal(sub.status, "SUBMITTED");

    const syncBundle = engine2.exportSyncBundle("batch-rt-test-1");
    assert.equal(syncBundle.attempts.length, 1);
    assert.ok(syncBundle.localAuditEvents.length >= 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
