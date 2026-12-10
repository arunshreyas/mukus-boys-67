import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

export const TTA_AUTHORITY_ID = "ghost-paper-tta-v1";

export class TimeAuthorityError extends Error {
  readonly status: 403 | 404 | 409 | 422 | 503;
  readonly code: string;

  constructor(
    status: 403 | 404 | 409 | 422 | 503,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface TtaKeyMaterial {
  signingPrivateKey: crypto.KeyObject;
  signingPublicKeyPem: string;
  signingPublicKeyFingerprint: string;
  sealKey: Buffer;
  signingKeyId: string;
  isDevKey: boolean;
}

export function resolveTtaKeys(): TtaKeyMaterial {
  const configuredPem = process.env.TTA_SIGNING_PRIVATE_KEY?.trim();
  const configuredSeal = process.env.TTA_SEAL_KEY?.trim();

  if (configuredPem && configuredSeal) {
    const signingPrivateKey = crypto.createPrivateKey(configuredPem);
    const publicKey = crypto.createPublicKey(signingPrivateKey);
    const signingPublicKeyPem = publicKey
      .export({ type: "spki", format: "pem" })
      .toString();
    const signingPublicKeyFingerprint = crypto
      .createHash("sha256")
      .update(signingPublicKeyPem, "utf8")
      .digest("hex");
    const sealKey = /^[0-9a-fA-F]{64}$/.test(configuredSeal)
      ? Buffer.from(configuredSeal, "hex")
      : crypto
          .createHash("sha256")
          .update("ghost-paper:tta-seal:v1:" + configuredSeal)
          .digest();

    return {
      signingPrivateKey,
      signingPublicKeyPem,
      signingPublicKeyFingerprint,
      sealKey,
      signingKeyId: process.env.TTA_SIGNING_KEY_ID?.trim() || "prod-tta-ed25519-v1",
      isDevKey: false,
    };
  }

  if (process.env.NODE_ENV === "production") {
    throw new TimeAuthorityError(
      503,
      "TTA_KEYS_UNCONFIGURED",
      "TTA_SIGNING_PRIVATE_KEY and TTA_SEAL_KEY must be configured in production"
    );
  }

  const seed32 = crypto
    .createHash("sha256")
    .update("ghost-paper:dev-only-tta-ed25519:" + (process.env.DATABASE_URL ?? "local"))
    .digest();
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const signingPrivateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed32]),
    format: "der",
    type: "pkcs8",
  });
  const publicKey = crypto.createPublicKey(signingPrivateKey);
  const signingPublicKeyPem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  const signingPublicKeyFingerprint = crypto
    .createHash("sha256")
    .update(signingPublicKeyPem, "utf8")
    .digest("hex");
  const sealKey = crypto
    .createHash("sha256")
    .update("ghost-paper:dev-only-tta-seal-v1:" + (process.env.DATABASE_URL ?? "local"))
    .digest();

  return {
    signingPrivateKey,
    signingPublicKeyPem,
    signingPublicKeyFingerprint,
    sealKey,
    signingKeyId: "DEV-ONLY-TTA-ED25519-V1",
    isDevKey: true,
  };
}

export interface SealedTimeEnvelope {
  v: 1;
  alg: "AES-256-GCM";
  authorityId: string;
  ivBase64: string;
  tagBase64: string;
  ciphertextBase64: string;
}

export function sealTimeReleaseSecret(params: {
  examId: string;
  releaseTime: Date;
  commitmentHash: string;
  timeSecret: Buffer;
}): SealedTimeEnvelope {
  const keys = resolveTtaKeys();
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(
    `tta-seal-v1|${params.examId}|${params.releaseTime.toISOString()}|${params.commitmentHash}`,
    "utf8"
  );
  const cipher = crypto.createCipheriv("aes-256-gcm", keys.sealKey, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([
    cipher.update(params.timeSecret),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: "AES-256-GCM",
    authorityId: TTA_AUTHORITY_ID,
    ivBase64: iv.toString("base64"),
    tagBase64: tag.toString("base64"),
    ciphertextBase64: encrypted.toString("base64"),
  };
}

export function unsealTimeReleaseSecret(params: {
  envelope: SealedTimeEnvelope;
  examId: string;
  releaseTime: Date;
  commitmentHash: string;
}): Buffer {
  const keys = resolveTtaKeys();
  const aad = Buffer.from(
    `tta-seal-v1|${params.examId}|${params.releaseTime.toISOString()}|${params.commitmentHash}`,
    "utf8"
  );
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    keys.sealKey,
    Buffer.from(params.envelope.ivBase64, "base64")
  );
  decipher.setAAD(aad);
  decipher.setAuthTag(Buffer.from(params.envelope.tagBase64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(params.envelope.ciphertextBase64, "base64")),
    decipher.final(),
  ]);
}

function buildTtaAuthPayload(params: {
  examId: string;
  authorityId: string;
  releaseTimeIso: string;
  authorizedAtIso: string;
  expiresAtIso: string;
  nonce: string;
}): Buffer {
  return Buffer.from(
    `tta-auth-v1|${params.examId}|${params.authorityId}|${params.releaseTimeIso}|${params.authorizedAtIso}|${params.expiresAtIso}|${params.nonce}`,
    "utf8"
  );
}

/**
 * Independent Trusted-Time Authority gate.
 * Refuses to release timeSecret before `releaseTime` regardless of trustee approvals.
 * `nowOverrideForTest` is strictly rejected when NODE_ENV === "production".
 */
export async function requestTrustedTimeAuthorization(params: {
  examId: string;
  actorId?: string;
  requestId?: string;
  nowOverrideForTest?: Date;
}): Promise<{
  authorization: {
    id: string;
    examId: string;
    authorityId: string;
    releaseTime: Date;
    authorizedAt: Date;
    expiresAt: Date;
    nonce: string;
    signature: string;
    publicKeyFingerprint: string;
    status: string;
  };
  timeSecret: Buffer;
}> {
  const requestId = params.requestId ?? crypto.randomUUID();
  if (params.nowOverrideForTest && process.env.NODE_ENV === "production") {
    throw new TimeAuthorityError(
      403,
      "CLOCK_OVERRIDE_FORBIDDEN",
      "Time override is forbidden in production"
    );
  }

  const now = params.nowOverrideForTest ?? new Date();
  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
    include: {
      releasePolicy: true,
      assignmentCommitment: true,
    },
  });

  if (!exam || !exam.releasePolicy || !exam.assignmentCommitment) {
    throw new TimeAuthorityError(
      404,
      "RELEASE_POLICY_NOT_FOUND",
      "Exam release policy or frozen commitment not found"
    );
  }

  if (now.getTime() < exam.releasePolicy.releaseTime.getTime()) {
    await recordAuditEvent({
      requestId,
      actorId: params.actorId ?? null,
      action: "TTA_RELEASE_DENIED_PREMATURE",
      resourceType: "TrustedTimeAuthorization",
      resourceId: exam.id,
      outcome: "DENIED",
      reasonCode: "PREMATURE_TIME_REQUEST",
      metadata: {
        authorityTimeIso: now.toISOString(),
        releaseTimeIso: exam.releasePolicy.releaseTime.toISOString(),
      },
    });
    throw new TimeAuthorityError(
      403,
      "PREMATURE_RELEASE_BLOCKED",
      `Trusted-time authority blocks release until ${exam.releasePolicy.releaseTime.toISOString()}`
    );
  }

  const keys = resolveTtaKeys();
  const timeSecret = unsealTimeReleaseSecret({
    envelope: exam.releasePolicy.timeSecretEnvelope as unknown as SealedTimeEnvelope,
    examId: exam.id,
    releaseTime: exam.releasePolicy.releaseTime,
    commitmentHash: exam.assignmentCommitment.commitmentHash,
  });

  const existing = await prisma.trustedTimeAuthorization.findUnique({
    where: { examId: exam.id },
  });
  if (existing && existing.status === "AUTHORIZED") {
    return { authorization: existing, timeSecret };
  }

  const nonce = crypto.randomBytes(16).toString("hex");
  const expiresAt = new Date(
    Math.max(exam.endTime.getTime(), now.getTime()) + 6 * 3600 * 1000
  );
  const payload = buildTtaAuthPayload({
    examId: exam.id,
    authorityId: TTA_AUTHORITY_ID,
    releaseTimeIso: exam.releasePolicy.releaseTime.toISOString(),
    authorizedAtIso: now.toISOString(),
    expiresAtIso: expiresAt.toISOString(),
    nonce,
  });
  const signature = crypto
    .sign(null, payload, keys.signingPrivateKey)
    .toString("base64");

  const authorization = await prisma.trustedTimeAuthorization.upsert({
    where: { examId: exam.id },
    create: {
      examId: exam.id,
      authorityId: TTA_AUTHORITY_ID,
      releaseTime: exam.releasePolicy.releaseTime,
      authorizedAt: now,
      expiresAt,
      nonce,
      signature,
      publicKeyFingerprint: keys.signingPublicKeyFingerprint,
      status: "AUTHORIZED",
    },
    update: {
      authorizedAt: now,
      expiresAt,
      nonce,
      signature,
      publicKeyFingerprint: keys.signingPublicKeyFingerprint,
      status: "AUTHORIZED",
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId ?? null,
    action: "TTA_RELEASE_AUTHORIZED",
    resourceType: "TrustedTimeAuthorization",
    resourceId: authorization.id,
    outcome: "ALLOWED",
    metadata: {
      examId: exam.id,
      authorityId: TTA_AUTHORITY_ID,
    },
  });

  return { authorization, timeSecret };
}

export function verifyTrustedTimeAuthorizationRecord(record: {
  examId: string;
  authorityId: string;
  releaseTime: Date;
  authorizedAt: Date;
  expiresAt: Date;
  nonce: string;
  signature: string;
  publicKeyFingerprint: string;
}): boolean {
  const keys = resolveTtaKeys();
  if (record.publicKeyFingerprint !== keys.signingPublicKeyFingerprint) {
    return false;
  }
  if (record.authorizedAt.getTime() < record.releaseTime.getTime()) {
    return false;
  }
  const payload = buildTtaAuthPayload({
    examId: record.examId,
    authorityId: record.authorityId,
    releaseTimeIso: record.releaseTime.toISOString(),
    authorizedAtIso: record.authorizedAt.toISOString(),
    expiresAtIso: record.expiresAt.toISOString(),
    nonce: record.nonce,
  });
  return crypto.verify(
    null,
    payload,
    crypto.createPublicKey(keys.signingPublicKeyPem),
    Buffer.from(record.signature, "base64")
  );
}
