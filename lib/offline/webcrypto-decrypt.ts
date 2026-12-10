import type { OfflinePackageRecord } from "@/lib/offline/indexeddb";
import type { PlaintextExamPaperPayload } from "@/services/crypto/paper-package";

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = b64url.length % 4 === 0 ? "" : "=".repeat(4 - (b64url.length % 4));
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return base64ToBytes(b64);
}

function pemToDerBytes(pem: string): Uint8Array<ArrayBuffer> {
  const b64 = pem
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, "")
    .replace(/-----END [A-Z0-9 ]+-----/g, "")
    .replace(/\s+/g, "");
  return base64ToBytes(b64);
}

function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(digest);
}

/**
 * Pure Browser Web Crypto offline verification & decryption.
 * Requires zero Supabase queries, zero Clerk API calls, and zero internet access.
 */
export async function verifyAndDecryptOfflinePackage(params: {
  pkg: OfflinePackageRecord;
  centrePrivateKeyPem: string;
  compactReleasePayload: string;
}): Promise<PlaintextExamPaperPayload> {
  const { pkg, centrePrivateKeyPem, compactReleasePayload } = params;
  const trimmed = compactReleasePayload.trim();
  const b64 = trimmed.startsWith("GP1:") ? trimmed.slice(4) : trimmed;
  const raw = base64UrlToBytes(b64);

  if (raw.length !== 119) {
    throw new Error(
      `Invalid release payload length: expected 119 bytes, got ${raw.length}`
    );
  }
  if (raw[0] !== 0x01) {
    throw new Error(`Unsupported release payload version: ${raw[0]}`);
  }

  const enc = new TextEncoder();
  const examHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", enc.encode(pkg.examId))
  ).slice(0, 8);
  const centreHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", enc.encode(pkg.centreId))
  ).slice(0, 8);

  if (bytesToHex(raw.slice(1, 9)) !== bytesToHex(examHash)) {
    throw new Error("Release payload is bound to a different examination");
  }
  if (bytesToHex(raw.slice(9, 17)) !== bytesToHex(centreHash)) {
    throw new Error("Release payload is bound to a different centre");
  }
  const pkgVersion = (raw[17] << 8) | raw[18];
  if (pkgVersion !== pkg.packageVersion) {
    throw new Error("Release payload package version mismatch");
  }

  // Verify Ed25519 signature over bytes 0..54 using pinned releaseAuthorityPublicKeyPem
  const ttaPubKey = await crypto.subtle.importKey(
    "spki",
    pemToDerBytes(pkg.manifest.releaseAuthorityPublicKeyPem),
    { name: "Ed25519" },
    false,
    ["verify"]
  );
  const sigValid = await crypto.subtle.verify(
    "Ed25519",
    ttaPubKey,
    raw.slice(55, 119),
    raw.slice(0, 55)
  );
  if (!sigValid) {
    throw new Error("Compact release payload Ed25519 signature is invalid");
  }

  // Verify ciphertext integrity
  const ciphertextBytes = base64ToBytes(pkg.ciphertextBase64);
  const actualCipherSha = await sha256Hex(ciphertextBytes);
  if (actualCipherSha !== pkg.ciphertextSha256) {
    throw new Error("Offline package ciphertext SHA-256 integrity check failed");
  }

  // X25519 ECDH with centre private key & ephemeral package public key
  const centrePrivKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToDerBytes(centrePrivateKeyPem),
    { name: "X25519" },
    false,
    ["deriveBits"]
  );
  const ephPubKey = await crypto.subtle.importKey(
    "spki",
    pemToDerBytes(pkg.ephemeralPublicKeyPem),
    { name: "X25519" },
    false,
    []
  );
  const ecdhBits = await crypto.subtle.deriveBits(
    { name: "X25519", public: ephPubKey },
    centrePrivKey,
    256
  );

  const kReleaseCentre = raw.slice(23, 55);
  const ecdhArr = new Uint8Array(ecdhBits);
  const ikm = new Uint8Array(new ArrayBuffer(64));
  ikm.set(kReleaseCentre, 0);
  ikm.set(ecdhArr, 32);

  const hkdfBase = await crypto.subtle.importKey("raw", ikm, "HKDF", false, [
    "deriveKey",
  ]);
  const aesKey = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: enc.encode(pkg.commitmentHash),
      info: enc.encode(`gp-paper-v1|${pkg.paperId}|v${pkg.packageVersion}`),
    },
    hkdfBase,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  const iv = base64ToBytes(pkg.ivBase64);
  const tag = base64ToBytes(pkg.authTagBase64);
  const combined = new Uint8Array(new ArrayBuffer(ciphertextBytes.length + tag.length));
  combined.set(ciphertextBytes, 0);
  combined.set(tag, ciphertextBytes.length);

  const plaintextBuf = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: enc.encode(pkg.aad),
    },
    aesKey,
    combined
  );

  return JSON.parse(new TextDecoder().decode(plaintextBuf)) as PlaintextExamPaperPayload;
}

/**
 * Demonstration-only student allocation count per centre until Phase 4 ExamEnrollment is active.
 */
export function getDemoRegisteredStudentCount(centreCode: string): number {
  let hash = 0;
  for (let i = 0; i < centreCode.length; i++) {
    hash = (hash * 31 + centreCode.charCodeAt(i)) >>> 0;
  }
  return 120 + (hash % 61); // 120..180 demo students
}
