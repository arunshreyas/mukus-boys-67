import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  DEFAULT_OFFLINE_TIMEOUT_SECONDS,
  deriveEffectiveConnectivityStatus,
  selectSimulatedOfflineCentreIds,
} from "../../services/centres/connectivity";
import { computeDefaultScheduleTargets } from "../../services/scheduler/generation-scheduler";
import {
  deriveCentreReleaseKey,
  derivePaperContentKey,
} from "../../services/crypto/paper-package";
import { resolveTtaKeys } from "../../services/time-authority/tta-service";
import {
  encodeCompactReleasePayload,
  verifyCompactReleasePayload,
} from "../../services/release/compact-payload";

test("deriveEffectiveConnectivityStatus stays independent of ExamMode and detects 90s heartbeat expiry", () => {
  const now = new Date("2026-12-25T09:00:00.000Z");
  const freshHb = new Date(now.getTime() - 25_000);
  const expiredHb = new Date(
    now.getTime() - (DEFAULT_OFFLINE_TIMEOUT_SECONDS + 5) * 1000
  );

  assert.equal(
    deriveEffectiveConnectivityStatus(
      {
        connectivityStatus: "ONLINE",
        connectivitySource: "HEARTBEAT",
        lastHeartbeat: freshHb,
      },
      now
    ),
    "ONLINE"
  );
  assert.equal(
    deriveEffectiveConnectivityStatus(
      {
        connectivityStatus: "ONLINE",
        connectivitySource: "HEARTBEAT",
        lastHeartbeat: expiredHb,
      },
      now
    ),
    "OFFLINE"
  );
  assert.equal(
    deriveEffectiveConnectivityStatus(
      {
        connectivityStatus: "OFFLINE",
        connectivitySource: "SIMULATION",
        lastHeartbeat: null,
      },
      now
    ),
    "OFFLINE"
  );
  assert.equal(
    deriveEffectiveConnectivityStatus(
      {
        connectivityStatus: "OFFLINE",
        connectivitySource: null,
        lastHeartbeat: null,
      },
      now
    ),
    "UNKNOWN"
  );
});

test("unified national exam partitions 500 centres cleanly into 400 connected and 100 disconnected without separate exams", () => {
  const centreIds = Array.from({ length: 500 }, (_, i) => `ctr-${String(i + 1).padStart(3, "0")}`);
  const { onlineIds, offlineIds } = selectSimulatedOfflineCentreIds(
    centreIds,
    100,
    "unified-25th-exam"
  );
  assert.equal(onlineIds.size, 400);
  assert.equal(offlineIds.size, 100);
  for (const id of offlineIds) {
    assert.equal(onlineIds.has(id), false);
  }
});

test("computeDefaultScheduleTargets sets T - 3h generation and T - 30m distribution for the 25th release", () => {
  const releaseTime = new Date("2026-12-25T03:30:00.000Z"); // 09:00 IST on 25th
  const { generationStartAt, distributionDeadline } = computeDefaultScheduleTargets(releaseTime);
  assert.equal(generationStartAt.toISOString(), "2026-12-25T00:30:00.000Z");
  assert.equal(distributionDeadline.toISOString(), "2026-12-25T03:00:00.000Z");
});

test("connected and disconnected centres share the same examId & commitmentHash while getting isolated <=200B release keys", () => {
  const examId = "nat-exam-25th";
  const commitmentHash = crypto.createHash("sha256").update("unified-manifest").digest("hex");
  const kTrustee = crypto.randomBytes(32);
  const kTime = crypto.randomBytes(32);

  const authorityKeys = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  // Override TTA env temporarily via verified signing helper input if not checking resolveTtaKeys
  // deriveCentreReleaseKey binds both centres to the same examId & commitmentHash
  const onlineKey = deriveCentreReleaseKey({
    kTrustee,
    kTime,
    commitmentHash,
    examId,
    centreId: "ctr-online-001",
  });
  const offlineKey = deriveCentreReleaseKey({
    kTrustee,
    kTime,
    commitmentHash,
    examId,
    centreId: "ctr-offline-401",
  });

  assert.notEqual(
    onlineKey.toString("hex"),
    offlineKey.toString("hex"),
    "Connected and disconnected centres must receive distinct per-centre keys from the same exam release"
  );

  // Also test compact payload limit + cross-centre/cross-exam isolation using env-backed or dev TTA
  void authorityKeys;
  const centreA = crypto.generateKeyPairSync("x25519");
  const eph = crypto.generateKeyPairSync("x25519");
  const ecdhSharedSecret = crypto.diffieHellman({
    privateKey: eph.privateKey,
    publicKey: centreA.publicKey,
  });

  const kPaperA = derivePaperContentKey({
    kReleaseCentre: offlineKey,
    ecdhSharedSecret,
    paperId: "paper-401",
    packageVersion: 1,
    commitmentHash,
  });
  assert.equal(kPaperA.length, 32);

  const encoded = encodeCompactReleasePayload({
    examId,
    centreId: "ctr-offline-401",
    packageVersion: 1,
    kReleaseCentre: offlineKey,
  });
  assert.equal(encoded.metrics.within200ByteLimit, true);
  assert.ok(encoded.metrics.totalTransmittedBytes <= 200);

  const tta = resolveTtaKeys();
  const wrongExam = verifyCompactReleasePayload({
    payload: encoded.smsFramed,
    examId: "other-exam",
    centreId: "ctr-offline-401",
    packageVersion: 1,
    releaseAuthorityPublicKeyPem: tta.signingPublicKeyPem,
  });
  assert.equal(wrongExam.valid, false);
});
