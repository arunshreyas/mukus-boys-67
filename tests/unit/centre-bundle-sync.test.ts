import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadOrFetchCentreBundle, verifyAndPersistCentreBundle } from "@/services/centre-runtime/bundle-sync";
import type { CentrePreDistributionBundle } from "@/services/centre-runtime/local-lan-server";

function buildSignedBundle(centreCode = "CTR-001", centreId = "centre-1"): {
  bundle: CentrePreDistributionBundle;
  publicKeyPem: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const publicKeyFingerprint = crypto.createHash("sha256").update(publicKeyPem).digest("hex");
  const ciphertext = Buffer.from("encrypted-paper-ciphertext");
  const ciphertextSha256 = crypto.createHash("sha256").update(ciphertext).digest("hex");
  const manifestJson = {
    protocolVersion: "gp-release-v1",
    examId: "exam-1",
    centreId,
    paperId: "paper-1",
    packageVersion: 1,
    commitmentHash: "commit",
    algorithm: "AES-256-GCM",
    keyExchangeAlgorithm: "X25519-HKDF-SHA256",
    ciphertextSha256,
    assetHashes: {},
    centrePublicKeyFingerprint: "centre-fp",
    ephemeralPublicKeyPem: "PEM",
    releaseAuthorityPublicKeyPem: publicKeyPem,
    releaseAuthorityFingerprint: publicKeyFingerprint,
  };
  const manifestHash = crypto.createHash("sha256").update(JSON.stringify(manifestJson)).digest("hex");
  const manifestSignature = crypto
    .sign(null, Buffer.from(manifestHash, "hex"), privateKey)
    .toString("base64");

  const bundle: CentrePreDistributionBundle = {
    bundleVersion: "1.0",
    exportedAtIso: new Date().toISOString(),
    exam: {
      id: "exam-1",
      name: "Demo Exam",
      releaseTimeIso: new Date().toISOString(),
      startTimeIso: new Date().toISOString(),
      endTimeIso: new Date(Date.now() + 3600_000).toISOString(),
      durationMinutes: 60,
      questionCount: 90,
      status: "DISTRIBUTED",
    },
    centre: {
      id: centreId,
      code: centreCode,
      name: "Demo Centre",
      registeredLocation: "Bengaluru",
      keyVersion: 1,
    },
    encryptedPackage: {
      id: "pkg-1",
      examId: "exam-1",
      centreId,
      paperId: "paper-1",
      packageVersion: 1,
      algorithm: "AES-256-GCM",
      protocolVersion: "gp-release-v1",
      ephemeralPublicKeyPem: "PEM",
      ivBase64: "AAAAAAAAAAAAAAAA",
      authTagBase64: "AAAAAAAAAAAAAAAAAAAAAA==",
      aad: "aad",
      ciphertextBase64: ciphertext.toString("base64"),
      ciphertextSha256,
      manifestJson,
      manifestHash,
      manifestSignature,
      publicKeyFingerprint,
      commitmentHash: "commit",
    },
    workstations: [],
    candidates: [],
  };

  return { bundle, publicKeyPem };
}

test("loadOrFetchCentreBundle retries interrupted download, verifies, persists, acknowledges, and resumes from disk", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gp-bundle-sync-"));
  const targetPath = path.join(dir, "CTR-001.bundle.json");
  const { bundle, publicKeyPem } = buildSignedBundle("CTR-001", "centre-1");

  let fetchCalls = 0;
  let ackCalls = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/bundle")) {
      fetchCalls += 1;
      if (fetchCalls === 1) {
        return new Response("transient error", { status: 503 });
      }
      return new Response(JSON.stringify({ bundle }), { status: 200 });
    }
    if (url.endsWith("/acknowledge")) {
      ackCalls += 1;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };

  const first = await loadOrFetchCentreBundle({
    bundlePath: targetPath,
    centralUrl: "http://127.0.0.1:3000",
    examId: "exam-1",
    authToken: "centre-token",
    packageSigningPublicKeyPem: publicKeyPem,
    fetchImpl: mockFetch,
  });
  assert.equal(first.resumedFromDisk, false);
  assert.equal(fetchCalls, 2);
  assert.equal(ackCalls, 1);
  assert.equal(fs.existsSync(targetPath), true);

  const resumed = await loadOrFetchCentreBundle({
    bundlePath: targetPath,
    packageSigningPublicKeyPem: publicKeyPem,
    fetchImpl: async () => {
      throw new Error("Should not call network when resuming from disk");
    },
  });
  assert.equal(resumed.resumedFromDisk, true);
  assert.equal(resumed.bundle.centre.code, "CTR-001");
});

test("verifyAndPersistCentreBundle rejects cross-centre bundles", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gp-bundle-xcentre-"));
  const { bundle, publicKeyPem } = buildSignedBundle("CTR-002", "centre-2");

  assert.throws(
    () =>
      verifyAndPersistCentreBundle({
        bundle,
        packageSigningPublicKeyPem: publicKeyPem,
        expectedCentreCode: "CTR-001",
        targetPath: path.join(dir, "CTR-001.bundle.json"),
      }),
    /CROSS_CENTRE_BUNDLE_REJECTED/
  );
});
