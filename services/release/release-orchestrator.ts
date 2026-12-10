import crypto from "node:crypto";
import type { ReleaseChannel } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { verifyExamCommitment } from "@/services/commitments/assignment-commitment";
import {
  deriveCentreReleaseKey,
  verifyEncryptedPackageIntegrity,
} from "@/services/crypto/paper-package";
import { reconstructTrusteeMasterSecret } from "@/services/release/trustee-approval";
import {
  requestTrustedTimeAuthorization,
  TimeAuthorityError,
} from "@/services/time-authority/tta-service";
import {
  encodeCompactReleasePayload,
  simulateSmsDelivery,
} from "@/services/release/compact-payload";
import { createSecurityIncident } from "@/services/incidents/incident-service";
import { deriveEffectiveConnectivityStatus } from "@/services/centres/connectivity";

export class ReleaseError extends Error {
  readonly status: 403 | 404 | 409 | 422;
  readonly code: string;

  constructor(
    status: 403 | 404 | 409 | 422,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Central policy-enforced release orchestration.
 * Requires ALL mandatory conditions:
 *  1. Exam DISTRIBUTED or RELEASED
 *  2. Verified frozen AssignmentCommitment
 *  3. Verified EncryptedPaperPackage + ACTIVE CentreCredential
 *  4. >= required distinct active trustee Shamir approvals
 *  5. Independent Trusted-Time Authority authorization (now >= releaseTime)
 * Fails closed and creates a SecurityIncident on any violation.
 */
export async function authorizeCentreRelease(params: {
  examId: string;
  centreId: string;
  actorId: string;
  channel?: ReleaseChannel;
  requestId?: string;
  nowOverrideForTest?: Date;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
    include: {
      releasePolicy: true,
    },
  });
  if (!exam || !exam.releasePolicy) {
    throw new ReleaseError(
      404,
      "EXAM_OR_POLICY_NOT_FOUND",
      "Examination or release policy not found"
    );
  }

  if (exam.status !== "DISTRIBUTED" && exam.status !== "RELEASED") {
    await createSecurityIncident({
      incidentType: "INVALID_STATE_RELEASE_ATTEMPT",
      severity: "HIGH",
      examId: exam.id,
      centreId: params.centreId,
      actorId: params.actorId,
      description: `Release requested while exam in status ${exam.status}`,
    });
    throw new ReleaseError(
      409,
      "EXAM_NOT_DISTRIBUTED",
      `Examination must be DISTRIBUTED or RELEASED (current: ${exam.status})`
    );
  }

  const commitment = await verifyExamCommitment(exam.id);
  if (!commitment.verified || !commitment.commitmentHash) {
    await createSecurityIncident({
      incidentType: "COMMITMENT_VERIFICATION_FAILURE",
      severity: "CRITICAL",
      examId: exam.id,
      centreId: params.centreId,
      actorId: params.actorId,
      description: `Assignment commitment verification failed during release: ${commitment.failures.join(", ")}`,
    });
    throw new ReleaseError(
      409,
      "COMMITMENT_VERIFICATION_FAILED",
      "Frozen assignment commitment failed verification"
    );
  }

  const centre = await prisma.centre.findUnique({
    where: { id: params.centreId },
    include: {
      credentials: {
        where: { status: "ACTIVE" },
        take: 1,
      },
    },
  });
  if (!centre || centre.status !== "ACTIVE" || centre.credentials.length === 0) {
    await createSecurityIncident({
      incidentType: "INVALID_CENTRE_CREDENTIAL_RELEASE",
      severity: "HIGH",
      examId: exam.id,
      centreId: params.centreId,
      actorId: params.actorId,
      description: "Centre missing or has no ACTIVE X25519 credential",
    });
    throw new ReleaseError(
      403,
      "CENTRE_CREDENTIAL_INVALID",
      "Centre does not have an ACTIVE credential"
    );
  }

  const pkg = await prisma.encryptedPaperPackage.findFirst({
    where: { examId: exam.id, centreId: centre.id },
    orderBy: { packageVersion: "desc" },
  });
  if (!pkg) {
    throw new ReleaseError(
      404,
      "PACKAGE_NOT_FOUND",
      "Encrypted package not found for centre"
    );
  }
  const pkgCheck = verifyEncryptedPackageIntegrity(pkg);
  if (!pkgCheck.valid) {
    await createSecurityIncident({
      incidentType: "INVALID_PACKAGE_VERIFICATION",
      severity: "CRITICAL",
      examId: exam.id,
      centreId: centre.id,
      actorId: params.actorId,
      description: `Package integrity failed at release: ${pkgCheck.reason}`,
    });
    throw new ReleaseError(
      422,
      pkgCheck.reason ?? "PACKAGE_INTEGRITY_FAILED",
      "Encrypted package integrity check failed"
    );
  }

  // 4. Trustee threshold Shamir reconstruction
  const { kTrustee, approvalCount } = await reconstructTrusteeMasterSecret(
    exam.id
  ).catch(async (err) => {
    await createSecurityIncident({
      incidentType: "INSUFFICIENT_TRUSTEE_AUTHORISATION",
      severity: "HIGH",
      examId: exam.id,
      centreId: centre.id,
      actorId: params.actorId,
      description: err instanceof Error ? err.message : "Trustee threshold not met",
    });
    throw err;
  });

  // 5. Independent Trusted-Time Authority gate
  const { authorization, timeSecret } = await requestTrustedTimeAuthorization({
    examId: exam.id,
    actorId: params.actorId,
    requestId,
    nowOverrideForTest: params.nowOverrideForTest,
  }).catch(async (err) => {
    if (err instanceof TimeAuthorityError && err.code === "PREMATURE_RELEASE_BLOCKED") {
      await createSecurityIncident({
        incidentType: "PREMATURE_RELEASE_REQUEST",
        severity: "HIGH",
        examId: exam.id,
        centreId: centre.id,
        actorId: params.actorId,
        description: err.message,
      });
    }
    throw err;
  });

  // 6. Derive centre-specific release material and encode <= 200 byte payload
  const kReleaseCentre = deriveCentreReleaseKey({
    kTrustee,
    kTime: timeSecret,
    commitmentHash: commitment.commitmentHash,
    examId: exam.id,
    centreId: centre.id,
  });

  const encoded = encodeCompactReleasePayload({
    examId: exam.id,
    centreId: centre.id,
    packageVersion: pkg.packageVersion,
    kReleaseCentre,
  });

  if (!encoded.metrics.within200ByteLimit) {
    throw new ReleaseError(
      422,
      "OFFLINE_PAYLOAD_SIZE_EXCEEDED",
      `Compact payload exceeded 200 bytes: ${encoded.metrics.totalTransmittedBytes}`
    );
  }

  const effectiveConnectivityStatus = deriveEffectiveConnectivityStatus(centre);
  const channel: ReleaseChannel =
    params.channel ??
    (effectiveConnectivityStatus === "OFFLINE"
      ? "OFFLINE_SMS_COMPACT"
      : "ONLINE_API");

  const payloadHash = crypto
    .createHash("sha256")
    .update(encoded.rawBuffer)
    .digest("hex");

  await prisma.$transaction(async (tx) => {
    await tx.releaseEnvelope.upsert({
      where: { examId_centreId: { examId: exam.id, centreId: centre.id } },
      create: {
        examId: exam.id,
        centreId: centre.id,
        packageId: pkg.id,
        channel,
        payloadHash,
        payloadSizeBytes: encoded.metrics.totalTransmittedBytes,
      },
      update: {
        channel,
        payloadHash,
        payloadSizeBytes: encoded.metrics.totalTransmittedBytes,
      },
    });

    if (exam.status === "DISTRIBUTED") {
      await tx.exam.update({
        where: { id: exam.id },
        data: { status: "RELEASED" },
      });
    }

    await tx.releaseEvent.create({
      data: {
        examId: exam.id,
        centreId: centre.id,
        actorId: params.actorId,
        eventType: "CENTRE_RELEASE_AUTHORIZED",
        outcome: "ALLOWED",
        channel,
        metadata: {
          approvalCount,
          ttaAuthorizationId: authorization.id,
          payloadSizeBytes: encoded.metrics.totalTransmittedBytes,
          effectiveConnectivityStatus,
          connectivitySource: centre.connectivitySource,
        },
      },
    });
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    action: "CENTRE_PAPER_RELEASE_AUTHORIZED",
    resourceType: "ReleaseEnvelope",
    resourceId: `${exam.id}:${centre.id}`,
    outcome: "ALLOWED",
    metadata: {
      channel,
      payloadSizeBytes: encoded.metrics.totalTransmittedBytes,
      effectiveConnectivityStatus,
      connectivitySource: centre.connectivitySource,
    },
  });

  return {
    examId: exam.id,
    centreId: centre.id,
    centreCode: centre.code,
    paperId: pkg.paperId,
    packageVersion: pkg.packageVersion,
    channel,
    compactPayload: encoded.smsFramed,
    base64UrlPayload: encoded.base64Url,
    metrics: encoded.metrics,
    simulatedSms:
      channel === "OFFLINE_SMS_COMPACT"
        ? simulateSmsDelivery({
            centreCode: centre.code,
            smsFramedPayload: encoded.smsFramed,
          })
        : null,
    ttaAuthorizationId: authorization.id,
  };
}

export async function recordCentreReleaseReceipt(params: {
  examId: string;
  centreId: string;
  packageId: string;
  channel: ReleaseChannel;
  verifiedOffline: boolean;
  printedCopies?: number;
  actorId: string;
  requestId?: string;
}) {
  const envelope = await prisma.releaseEnvelope.findUnique({
    where: { examId_centreId: { examId: params.examId, centreId: params.centreId } },
    select: { packageId: true },
  });
  if (!envelope || envelope.packageId !== params.packageId) {
    throw new ReleaseError(409, "RELEASE_RECEIPT_MISMATCH", "No matching authorised release for this centre and package");
  }
  const receipt = await prisma.centreReleaseReceipt.upsert({
    where: {
      examId_centreId: { examId: params.examId, centreId: params.centreId },
    },
    create: {
      examId: params.examId,
      centreId: params.centreId,
      packageId: params.packageId,
      channel: params.channel,
      decryptedAt: new Date(),
      verifiedOffline: params.verifiedOffline,
      printedCopies: params.printedCopies ?? null,
    },
    update: {
      verifiedOffline: params.verifiedOffline,
      printedCopies: params.printedCopies ?? undefined,
      acknowledgedAt: new Date(),
    },
  });

  await recordAuditEvent({
    requestId: params.requestId ?? crypto.randomUUID(),
    actorId: params.actorId,
    action: "CENTRE_RELEASE_RECEIPT_RECORDED",
    resourceType: "CentreReleaseReceipt",
    resourceId: receipt.id,
    outcome: "ALLOWED",
    metadata: {
      examId: params.examId,
      centreId: params.centreId,
      verifiedOffline: params.verifiedOffline,
    },
  });

  return receipt;
}
