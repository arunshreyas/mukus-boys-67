import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

export class CredentialError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 422;
  readonly code: string;

  constructor(
    status: 400 | 403 | 404 | 409 | 422,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function computePublicKeyFingerprint(publicKeyPem: string): string {
  return crypto
    .createHash("sha256")
    .update(publicKeyPem.trim(), "utf8")
    .digest("hex");
}

export function validateX25519PublicKeyPem(publicKeyPem: string): {
  valid: boolean;
  fingerprint: string;
} {
  try {
    const keyObj = crypto.createPublicKey(publicKeyPem.trim());
    if (keyObj.asymmetricKeyType !== "x25519") {
      return { valid: false, fingerprint: "" };
    }
    const spkiPem = keyObj.export({ type: "spki", format: "pem" }).toString();
    return {
      valid: true,
      fingerprint: computePublicKeyFingerprint(spkiPem),
    };
  } catch {
    return { valid: false, fingerprint: "" };
  }
}

/**
 * Generates a fresh X25519 keypair. Private key is returned to caller only
 * (never stored in the database).
 */
export function generateX25519Keypair(): {
  publicKeyPem: string;
  privateKeyPem: string;
  fingerprint: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("x25519");
  const publicKeyPem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  const privateKeyPem = privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  return {
    publicKeyPem,
    privateKeyPem,
    fingerprint: computePublicKeyFingerprint(publicKeyPem),
  };
}

/**
 * Development-only deterministic X25519 keypair derivation for the 500 demo centres.
 * NEVER available in production; private key is never stored in Supabase.
 */
export function deriveDevCentreKeypair(
  centreCode: string,
  keyVersion = 1
): {
  publicKeyPem: string;
  privateKeyPem: string;
  fingerprint: string;
  isDevKey: true;
} {
  if (process.env.NODE_ENV === "production") {
    throw new CredentialError(
      403,
      "DEV_KEY_DISABLED_IN_PRODUCTION",
      "Development centre key derivation is disabled in production"
    );
  }
  const seed32 = crypto
    .createHash("sha256")
    .update(
      `ghost-paper:dev-only-centre-x25519:v${keyVersion}:${centreCode}:${process.env.DATABASE_URL ?? "local"}`
    )
    .digest();
  // RFC 8410 PKCS#8 prefix for X25519 private key (OID 1.3.101.110)
  const pkcs8Prefix = Buffer.from("302e020100300506032b656e04220420", "hex");
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed32]),
    format: "der",
    type: "pkcs8",
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const publicKeyPem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  const privateKeyPem = privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  return {
    publicKeyPem,
    privateKeyPem,
    fingerprint: computePublicKeyFingerprint(publicKeyPem),
    isDevKey: true,
  };
}

export async function enrollCentreCredential(params: {
  centreId: string;
  publicKeyPem: string;
  isDevKey?: boolean;
  createdBy?: string;
  activateImmediately?: boolean;
  requestId?: string;
}) {
  const validation = validateX25519PublicKeyPem(params.publicKeyPem);
  if (!validation.valid) {
    throw new CredentialError(
      422,
      "INVALID_CENTRE_PUBLIC_KEY",
      "Centre public key must be a valid SPKI PEM X25519 key"
    );
  }

  const centre = await prisma.centre.findUnique({
    where: { id: params.centreId },
    select: { id: true, code: true, keyVersion: true },
  });
  if (!centre) {
    throw new CredentialError(404, "CENTRE_NOT_FOUND", "Centre not found");
  }

  const latest = await prisma.centreCredential.findFirst({
    where: { centreId: params.centreId },
    orderBy: { keyVersion: "desc" },
    select: { keyVersion: true },
  });
  const nextVersion = (latest?.keyVersion ?? 0) + 1;
  const now = new Date();

  const credential = await prisma.$transaction(async (tx) => {
    if (params.activateImmediately) {
      await tx.centreCredential.updateMany({
        where: { centreId: params.centreId, status: "ACTIVE" },
        data: { status: "ROTATED" },
      });
    }

    const created = await tx.centreCredential.create({
      data: {
        centreId: params.centreId,
        keyVersion: nextVersion,
        algorithm: "X25519",
        publicKeyPem: params.publicKeyPem.trim(),
        publicKeyFingerprint: validation.fingerprint,
        status: params.activateImmediately ? "ACTIVE" : "PENDING",
        isDevKey: params.isDevKey ?? false,
        activatedAt: params.activateImmediately ? now : null,
        createdBy: params.createdBy ?? null,
      },
    });

    if (params.activateImmediately) {
      await tx.centre.update({
        where: { id: params.centreId },
        data: {
          publicKey: validation.fingerprint,
          keyVersion: nextVersion,
        },
      });
    }

    return created;
  });

  await recordAuditEvent({
    requestId: params.requestId ?? crypto.randomUUID(),
    actorId: params.createdBy ?? null,
    action: params.activateImmediately
      ? "CENTRE_CREDENTIAL_ENROLLED_AND_ACTIVATED"
      : "CENTRE_CREDENTIAL_ENROLLED",
    resourceType: "CentreCredential",
    resourceId: credential.id,
    outcome: "ALLOWED",
    metadata: {
      centreId: params.centreId,
      keyVersion: nextVersion,
      fingerprint: validation.fingerprint,
      isDevKey: params.isDevKey ?? false,
    },
  });

  return credential;
}

export async function activateCentreCredential(
  credentialId: string,
  actorId: string,
  requestId?: string
) {
  const existing = await prisma.centreCredential.findUnique({
    where: { id: credentialId },
  });
  if (!existing) {
    throw new CredentialError(
      404,
      "CREDENTIAL_NOT_FOUND",
      "Centre credential not found"
    );
  }
  if (existing.status === "REVOKED") {
    throw new CredentialError(
      409,
      "CREDENTIAL_REVOKED",
      "Revoked credentials cannot be activated"
    );
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.centreCredential.updateMany({
      where: {
        centreId: existing.centreId,
        status: "ACTIVE",
        id: { not: credentialId },
      },
      data: { status: "ROTATED" },
    });

    const act = await tx.centreCredential.update({
      where: { id: credentialId },
      data: { status: "ACTIVE", activatedAt: now },
    });

    await tx.centre.update({
      where: { id: existing.centreId },
      data: {
        publicKey: existing.publicKeyFingerprint,
        keyVersion: existing.keyVersion,
      },
    });

    return act;
  });

  await recordAuditEvent({
    requestId: requestId ?? crypto.randomUUID(),
    actorId,
    action: "CENTRE_CREDENTIAL_ACTIVATED",
    resourceType: "CentreCredential",
    resourceId: credentialId,
    outcome: "ALLOWED",
    metadata: {
      centreId: existing.centreId,
      keyVersion: existing.keyVersion,
    },
  });

  return updated;
}

export async function revokeCentreCredential(
  credentialId: string,
  reason: string,
  actorId: string,
  requestId?: string
) {
  const existing = await prisma.centreCredential.findUnique({
    where: { id: credentialId },
  });
  if (!existing) {
    throw new CredentialError(
      404,
      "CREDENTIAL_NOT_FOUND",
      "Centre credential not found"
    );
  }
  if (existing.status === "REVOKED") {
    return existing;
  }

  const revoked = await prisma.centreCredential.update({
    where: { id: credentialId },
    data: {
      status: "REVOKED",
      revokedAt: new Date(),
      revokedReason: reason,
    },
  });

  await recordAuditEvent({
    requestId: requestId ?? crypto.randomUUID(),
    actorId,
    action: "CENTRE_CREDENTIAL_REVOKED",
    resourceType: "CentreCredential",
    resourceId: credentialId,
    outcome: "ALLOWED",
    reasonCode: reason,
    metadata: {
      centreId: existing.centreId,
      keyVersion: existing.keyVersion,
    },
  });

  return revoked;
}

export async function getActiveCentreCredential(centreId: string) {
  const cred = await prisma.centreCredential.findFirst({
    where: { centreId, status: "ACTIVE" },
    orderBy: { keyVersion: "desc" },
  });
  if (!cred) {
    throw new CredentialError(
      409,
      "CENTRE_CREDENTIAL_MISSING",
      `No active X25519 credential enrolled for centre ${centreId}`
    );
  }
  return cred;
}

/**
 * Provisions development-only X25519 credentials for all centres lacking an ACTIVE
 * CentreCredential. Skips centres that already have an active credential.
 */
export async function provisionDevCentreCredentials(actorId?: string): Promise<{
  totalCentres: number;
  alreadyActive: number;
  newlyProvisioned: number;
}> {
  if (process.env.NODE_ENV === "production") {
    throw new CredentialError(
      403,
      "DEV_PROVISIONING_DISABLED",
      "Demo centre credential provisioning is disabled in production"
    );
  }

  const centres = await prisma.centre.findMany({
    select: {
      id: true,
      code: true,
      credentials: {
        where: { status: "ACTIVE" },
        select: { id: true },
      },
    },
    orderBy: { code: "asc" },
  });

  const toProvision = centres.filter((c) => c.credentials.length === 0);
  const now = new Date();

  const prepared = toProvision.map((c) => ({
    centreId: c.id,
    kp: deriveDevCentreKeypair(c.code, 1),
  }));

  if (prepared.length > 0) {
    await prisma.centreCredential.createMany({
      data: prepared.map((item) => ({
        centreId: item.centreId,
        keyVersion: 1,
        algorithm: "X25519",
        publicKeyPem: item.kp.publicKeyPem,
        publicKeyFingerprint: item.kp.fingerprint,
        status: "ACTIVE",
        isDevKey: true,
        activatedAt: now,
        createdBy: actorId ?? "SYSTEM_DEV_PROVISION",
      })),
      skipDuplicates: true,
    });

    const ids = prepared.map((p) => p.centreId);
    const fps = prepared.map((p) => p.kp.fingerprint);
    await prisma.$executeRaw`
      UPDATE "Centre" AS c
      SET "publicKey" = u.fp, "keyVersion" = 1
      FROM unnest(${ids}::text[], ${fps}::text[]) AS u(id, fp)
      WHERE c.id = u.id
    `;
  }

  return {
    totalCentres: centres.length,
    alreadyActive: centres.length - toProvision.length,
    newlyProvisioned: toProvision.length,
  };
}
