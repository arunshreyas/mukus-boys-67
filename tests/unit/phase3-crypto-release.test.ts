import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { combineShares, splitSecret } from "@/services/crypto/shamir";
import {
  COMPACT_BINARY_SIZE_BYTES,
  COMPACT_MAX_TRANSMITTED_BYTES,
  encodeCompactReleasePayload,
  verifyCompactReleasePayload,
} from "@/services/release/compact-payload";
import { resolveTtaKeys } from "@/services/time-authority/tta-service";
import {
  deriveDevCentreKeypair,
  validateX25519PublicKeyPem,
} from "@/services/credentials/centre-credentials";
import {
  buildPackageAad,
  deriveCentreReleaseKey,
  derivePaperContentKey,
} from "@/services/crypto/paper-package";

test("Shamir 3-of-5 GF(256) reconstructs exact 32-byte secret from any 3 shares and fails with 2", () => {
  const secret = crypto.randomBytes(32);
  const shares = splitSecret(secret, 5, 3);
  assert.equal(shares.length, 5);

  const recA = combineShares([shares[0], shares[2], shares[4]]);
  const recB = combineShares([shares[1], shares[3], shares[4]]);
  assert.equal(recA.equals(secret), true);
  assert.equal(recB.equals(secret), true);

  // 2 shares must not reconstruct the secret
  const wrong = combineShares([shares[0], shares[1]]);
  assert.equal(wrong.equals(secret), false);
});

test("Compact offline release payload is <= 200 bytes and enforces bindings + Ed25519 signature", () => {
  const kReleaseCentre = crypto.randomBytes(32);
  const encoded = encodeCompactReleasePayload({
    examId: "exam-123",
    centreId: "centre-456",
    packageVersion: 1,
    issuedAtUnix: 1796900000,
    kReleaseCentre,
  });

  assert.equal(encoded.metrics.rawBinaryBytes, COMPACT_BINARY_SIZE_BYTES);
  assert.equal(encoded.metrics.within200ByteLimit, true);
  assert.ok(encoded.metrics.totalTransmittedBytes <= COMPACT_MAX_TRANSMITTED_BYTES);

  const tta = resolveTtaKeys();
  const valid = verifyCompactReleasePayload({
    payload: encoded.smsFramed,
    examId: "exam-123",
    centreId: "centre-456",
    packageVersion: 1,
    releaseAuthorityPublicKeyPem: tta.signingPublicKeyPem,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.kReleaseCentre?.equals(kReleaseCentre), true);

  // Reject wrong centre
  const wrongCentre = verifyCompactReleasePayload({
    payload: encoded.smsFramed,
    examId: "exam-123",
    centreId: "centre-999",
    packageVersion: 1,
    releaseAuthorityPublicKeyPem: tta.signingPublicKeyPem,
  });
  assert.equal(wrongCentre.valid, false);
  assert.equal(wrongCentre.reason, "CENTRE_BINDING_MISMATCH");

  // Reject wrong exam
  const wrongExam = verifyCompactReleasePayload({
    payload: encoded.smsFramed,
    examId: "exam-999",
    centreId: "centre-456",
    packageVersion: 1,
    releaseAuthorityPublicKeyPem: tta.signingPublicKeyPem,
  });
  assert.equal(wrongExam.valid, false);
  assert.equal(wrongExam.reason, "EXAM_BINDING_MISMATCH");
});

test("Centre X25519 ECDH + HKDF paper key derivation round-trips AES-256-GCM", () => {
  const centre = deriveDevCentreKeypair("CTR-001", 1);
  assert.equal(validateX25519PublicKeyPem(centre.publicKeyPem).valid, true);

  const eph = crypto.generateKeyPairSync("x25519");
  const kTrustee = crypto.randomBytes(32);
  const kTime = crypto.randomBytes(32);
  const commitmentHash = crypto.createHash("sha256").update("c1").digest("hex");

  const kRel = deriveCentreReleaseKey({
    kTrustee,
    kTime,
    commitmentHash,
    examId: "exam-1",
    centreId: "centre-1",
  });

  const sharedEnc = crypto.diffieHellman({
    privateKey: eph.privateKey,
    publicKey: crypto.createPublicKey(centre.publicKeyPem),
  });
  const sharedDec = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey(centre.privateKeyPem),
    publicKey: eph.publicKey,
  });
  assert.equal(sharedEnc.equals(sharedDec), true);

  const kPaper = derivePaperContentKey({
    kReleaseCentre: kRel,
    ecdhSharedSecret: sharedEnc,
    commitmentHash,
    paperId: "paper-1",
    packageVersion: 1,
  });

  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(
    buildPackageAad({
      examId: "exam-1",
      centreId: "centre-1",
      paperId: "paper-1",
      packageVersion: 1,
      commitmentHash,
    }),
    "utf8"
  );
  const cipher = crypto.createCipheriv("aes-256-gcm", kPaper, iv);
  cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(Buffer.from('{"ok":true}')), cipher.final()]);
  const tag = cipher.getAuthTag();

  const decipher = crypto.createDecipheriv("aes-256-gcm", kPaper, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  assert.equal(pt, '{"ok":true}');
});
