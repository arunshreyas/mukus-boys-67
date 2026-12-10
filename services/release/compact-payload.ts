import crypto from "node:crypto";
import { resolveTtaKeys } from "@/services/time-authority/tta-service";

export const COMPACT_PAYLOAD_VERSION = 0x01;
export const COMPACT_BINARY_SIZE_BYTES = 119;
export const COMPACT_MAX_TRANSMITTED_BYTES = 200;
export const COMPACT_SMS_PREFIX = "GP1:";

export interface CompactPayloadMetrics {
  rawBinaryBytes: number;
  base64UrlBytes: number;
  smsPrefixBytes: number;
  totalTransmittedBytes: number;
  within200ByteLimit: boolean;
}

export interface DecodedCompactPayload {
  version: number;
  examIdHashHex: string;
  centreIdHashHex: string;
  packageVersion: number;
  issuedAtUnix: number;
  kReleaseCentre: Buffer;
  signature: Buffer;
  signedBody: Buffer;
}

function hash8Bytes(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest().subarray(0, 8);
}

/**
 * Encodes the compact offline release payload:
 *   [0]      version (1 byte = 0x01)
 *   [1..8]   SHA256(examId)[0..8]
 *   [9..16]  SHA256(centreId)[0..8]
 *   [17..18] packageVersion (uint16be)
 *   [19..22] issuedAtUnix (uint32be)
 *   [23..54] kReleaseCentre (32 bytes)
 *   [55..118] Ed25519 signature over bytes [0..54] (64 bytes)
 * Total binary: 119 bytes. Base64url: 159 bytes. `GP1:` SMS frame: 163 bytes <= 200 bytes.
 */
export function encodeCompactReleasePayload(params: {
  examId: string;
  centreId: string;
  packageVersion: number;
  issuedAtUnix?: number;
  kReleaseCentre: Buffer;
}): {
  rawBuffer: Buffer;
  base64Url: string;
  smsFramed: string;
  metrics: CompactPayloadMetrics;
} {
  if (params.kReleaseCentre.length !== 32) {
    throw new Error("kReleaseCentre must be exactly 32 bytes");
  }

  const issuedAtUnix = params.issuedAtUnix ?? Math.floor(Date.now() / 1000);
  const body = Buffer.alloc(55);
  body.writeUInt8(COMPACT_PAYLOAD_VERSION, 0);
  hash8Bytes(params.examId).copy(body, 1);
  hash8Bytes(params.centreId).copy(body, 9);
  body.writeUInt16BE(params.packageVersion, 17);
  body.writeUInt32BE(issuedAtUnix, 19);
  params.kReleaseCentre.copy(body, 23);

  const ttaKeys = resolveTtaKeys();
  const signature = crypto.sign(null, body, ttaKeys.signingPrivateKey);
  if (signature.length !== 64) {
    throw new Error(`Expected 64-byte Ed25519 signature, got ${signature.length}`);
  }

  const rawBuffer = Buffer.concat([body, signature]);
  const base64Url = rawBuffer.toString("base64url");
  const smsFramed = `${COMPACT_SMS_PREFIX}${base64Url}`;
  const totalTransmittedBytes = Buffer.byteLength(smsFramed, "utf8");

  return {
    rawBuffer,
    base64Url,
    smsFramed,
    metrics: {
      rawBinaryBytes: rawBuffer.length,
      base64UrlBytes: Buffer.byteLength(base64Url, "utf8"),
      smsPrefixBytes: Buffer.byteLength(COMPACT_SMS_PREFIX, "utf8"),
      totalTransmittedBytes,
      within200ByteLimit: totalTransmittedBytes <= COMPACT_MAX_TRANSMITTED_BYTES,
    },
  };
}

export function decodeCompactReleasePayload(
  input: string | Buffer
): DecodedCompactPayload {
  let raw: Buffer;
  if (Buffer.isBuffer(input)) {
    raw = input;
  } else {
    const trimmed = input.trim();
    const b64 = trimmed.startsWith(COMPACT_SMS_PREFIX)
      ? trimmed.slice(COMPACT_SMS_PREFIX.length)
      : trimmed;
    raw = Buffer.from(b64, "base64url");
  }

  if (raw.length !== COMPACT_BINARY_SIZE_BYTES) {
    throw new Error(
      `Invalid compact release payload length: expected ${COMPACT_BINARY_SIZE_BYTES} bytes, got ${raw.length}`
    );
  }

  return {
    version: raw.readUInt8(0),
    examIdHashHex: raw.subarray(1, 9).toString("hex"),
    centreIdHashHex: raw.subarray(9, 17).toString("hex"),
    packageVersion: raw.readUInt16BE(17),
    issuedAtUnix: raw.readUInt32BE(19),
    kReleaseCentre: Buffer.from(raw.subarray(23, 55)),
    signature: Buffer.from(raw.subarray(55, 119)),
    signedBody: Buffer.from(raw.subarray(0, 55)),
  };
}

export function verifyCompactReleasePayload(params: {
  payload: string | Buffer;
  examId: string;
  centreId: string;
  packageVersion: number;
  releaseAuthorityPublicKeyPem: string;
}): { valid: boolean; reason?: string; kReleaseCentre?: Buffer; issuedAtUnix?: number } {
  try {
    const decoded = decodeCompactReleasePayload(params.payload);
    if (decoded.version !== COMPACT_PAYLOAD_VERSION) {
      return { valid: false, reason: "UNSUPPORTED_PAYLOAD_VERSION" };
    }
    if (decoded.examIdHashHex !== hash8Bytes(params.examId).toString("hex")) {
      return { valid: false, reason: "EXAM_BINDING_MISMATCH" };
    }
    if (decoded.centreIdHashHex !== hash8Bytes(params.centreId).toString("hex")) {
      return { valid: false, reason: "CENTRE_BINDING_MISMATCH" };
    }
    if (decoded.packageVersion !== params.packageVersion) {
      return { valid: false, reason: "PACKAGE_VERSION_MISMATCH" };
    }

    const sigOk = crypto.verify(
      null,
      decoded.signedBody,
      crypto.createPublicKey(params.releaseAuthorityPublicKeyPem),
      decoded.signature
    );
    if (!sigOk) {
      return { valid: false, reason: "INVALID_RELEASE_SIGNATURE" };
    }

    return {
      valid: true,
      kReleaseCentre: decoded.kReleaseCentre,
      issuedAtUnix: decoded.issuedAtUnix,
    };
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : "MALFORMED_PAYLOAD",
    };
  }
}

/**
 * Explicitly labelled demonstration SMS adapter.
 * Does NOT claim real telecom carrier delivery.
 */
export function simulateSmsDelivery(params: {
  centreCode: string;
  smsFramedPayload: string;
}) {
  const transmittedBytes = Buffer.byteLength(params.smsFramedPayload, "utf8");
  return {
    adapter: "SIMULATED_SMS_ADAPTER_DEMO_ONLY" as const,
    realTelecomDelivery: false as const,
    recipientCentreCode: params.centreCode,
    payload: params.smsFramedPayload,
    transmittedBytes,
    withinLimit: transmittedBytes <= COMPACT_MAX_TRANSMITTED_BYTES,
    dispatchedAtIso: new Date().toISOString(),
  };
}
