import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { combineShares } from "@/services/crypto/shamir";
import {
  decryptTrusteeShare,
  type EncryptedTrusteeShareRecord,
} from "@/services/crypto/paper-package";
import { createSecurityIncident } from "@/services/incidents/incident-service";

export class TrusteeError extends Error {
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

function resolveDevTrusteeEd25519Keypair(trusteeId: string) {
  const hostedDemo = process.env.VERCEL_ENV === "preview" && process.env.EXAM_DEMO_SCHEDULE === "1";
  if (process.env.NODE_ENV === "production" && !hostedDemo) {
    throw new TrusteeError(
      403,
      "TRUSTEE_KEY_REQUIRED",
      "Trustee Ed25519 signature must be provided by an external trustee key"
    );
  }
  const seed32 = crypto
    .createHash("sha256")
    .update(
      `ghost-paper:dev-only-trustee-ed25519:${trusteeId}:dev-fixed-seed-v1`
    )
    .digest();
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed32]),
    format: "der",
    type: "pkcs8",
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const publicKeyPem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  const fingerprint = crypto
    .createHash("sha256")
    .update(publicKeyPem, "utf8")
    .digest("hex");
  return { privateKey, publicKeyPem, fingerprint };
}

function buildApprovalPayload(params: {
  examId: string;
  policyId: string;
  trusteeId: string;
  shareIndex: number;
  commitmentHash: string;
}): Buffer {
  return Buffer.from(
    `gp-trustee-approval-v1|${params.examId}|${params.policyId}|${params.trusteeId}|${params.shareIndex}|${params.commitmentHash}`,
    "utf8"
  );
}

export async function getTrusteeReleaseSummary(examId: string) {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      assignmentCommitment: {
        select: {
          commitmentHash: true,
          manifestVersion: true,
          signingKeyId: true,
          createdAt: true,
        },
      },
      releasePolicy: {
        select: {
          id: true,
          protocolVersion: true,
          requiredApprovals: true,
          totalTrustees: true,
          releaseTime: true,
          trustedTimeAuthorityId: true,
        },
      },
      fairnessReports: {
        select: {
          abilityLevel: true,
          scoreSpread: true,
          threshold: true,
          passed: true,
        },
        orderBy: { abilityLevel: "asc" },
      },
      releaseApprovals: {
        where: { revokedAt: null },
        select: {
          trusteeId: true,
          shareIndex: true,
          commitmentHash: true,
          approvedAt: true,
        },
      },
    },
  });

  if (!exam) {
    throw new TrusteeError(404, "EXAM_NOT_FOUND", "Examination not found");
  }

  const distGrouped = await prisma.paperDistribution.groupBy({
    by: ["status"],
    where: { examId },
    _count: { _all: true },
  });

  return {
    examId: exam.id,
    name: exam.name,
    status: exam.status,
    releaseTime: exam.releaseTime,
    startTime: exam.startTime,
    endTime: exam.endTime,
    commitment: exam.assignmentCommitment,
    releasePolicy: exam.releasePolicy,
    fairnessReports: exam.fairnessReports,
    distributionReadiness: Object.fromEntries(
      distGrouped.map((g) => [g.status, g._count._all])
    ),
    approvalCount: exam.releaseApprovals.length,
    requiredApprovals:
      exam.releasePolicy?.requiredApprovals ?? exam.requiredTrusteeApprovals,
  };
}

export async function submitTrusteeApproval(params: {
  examId: string;
  trusteeId: string;
  commitmentHash: string;
  signature?: string;
  signingPublicKeyPem?: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();

  const trustee = await prisma.user.findUnique({
    where: { id: params.trusteeId },
    select: { id: true, role: true, status: true },
  });
  if (!trustee || trustee.role !== "TRUSTEE" || trustee.status !== "ACTIVE") {
    await createSecurityIncident({
      incidentType: "INVALID_TRUSTEE_APPROVAL",
      severity: "HIGH",
      examId: params.examId,
      actorId: params.trusteeId,
      description: "Non-trustee or inactive user attempted release approval",
    });
    throw new TrusteeError(
      403,
      "TRUSTEE_UNAUTHORIZED",
      "Only ACTIVE TRUSTEE accounts may submit release approvals"
    );
  }

  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
    include: {
      assignmentCommitment: true,
      releasePolicy: true,
    },
  });
  if (!exam || !exam.assignmentCommitment || !exam.releasePolicy) {
    throw new TrusteeError(
      409,
      "EXAM_NOT_READY_FOR_APPROVAL",
      "Exam must be frozen, committed, and encrypted before trustee approval"
    );
  }

  if (exam.assignmentCommitment.commitmentHash !== params.commitmentHash) {
    await createSecurityIncident({
      incidentType: "STALE_OR_MISMATCHED_TRUSTEE_APPROVAL",
      severity: "HIGH",
      examId: exam.id,
      actorId: trustee.id,
      description:
        "Trustee approval commitmentHash does not match current frozen AssignmentCommitment",
      evidenceRefs: {
        submittedHash: params.commitmentHash,
        expectedHash: exam.assignmentCommitment.commitmentHash,
      },
    });
    throw new TrusteeError(
      409,
      "COMMITMENT_HASH_MISMATCH",
      "Approval commitment hash does not match current frozen examination"
    );
  }

  const shares = exam.releasePolicy
    .trusteeSharesJson as unknown as EncryptedTrusteeShareRecord[];
  const assignedShare = shares.find((s) => s.trusteeId === trustee.id);
  if (!assignedShare) {
    throw new TrusteeError(
      403,
      "TRUSTEE_NOT_IN_POLICY",
      "Trustee is not assigned a Shamir share in this exam release policy"
    );
  }

  const existing = await prisma.releaseApproval.findUnique({
    where: {
      examId_trusteeId_commitmentHash: {
        examId: exam.id,
        trusteeId: trustee.id,
        commitmentHash: params.commitmentHash,
      },
    },
  });
  if (existing && !existing.revokedAt) {
    throw new TrusteeError(
      409,
      "DUPLICATE_TRUSTEE_APPROVAL",
      "Trustee has already approved this examination commitment"
    );
  }

  const payload = buildApprovalPayload({
    examId: exam.id,
    policyId: exam.releasePolicy.id,
    trusteeId: trustee.id,
    shareIndex: assignedShare.shareIndex,
    commitmentHash: params.commitmentHash,
  });

  let signature = params.signature;
  let signingKeyFingerprint: string;

  const hasExternalSignature = Boolean(signature && params.signingPublicKeyPem);
  if (signature && params.signingPublicKeyPem) {
    const valid = crypto.verify(
      null,
      payload,
      crypto.createPublicKey(params.signingPublicKeyPem),
      Buffer.from(signature, "base64")
    );
    if (!valid) {
      throw new TrusteeError(
        422,
        "INVALID_TRUSTEE_SIGNATURE",
        "Provided trustee Ed25519 signature is invalid"
      );
    }
    signingKeyFingerprint = crypto
      .createHash("sha256")
      .update(params.signingPublicKeyPem.trim(), "utf8")
      .digest("hex");
  } else {
    const devKeys = resolveDevTrusteeEd25519Keypair(trustee.id);
    signature = crypto
      .sign(null, payload, devKeys.privateKey)
      .toString("base64");
    signingKeyFingerprint = devKeys.fingerprint;
  }

  const approval = await prisma.releaseApproval.create({
    data: {
      examId: exam.id,
      policyId: exam.releasePolicy.id,
      trusteeId: trustee.id,
      shareIndex: assignedShare.shareIndex,
      commitmentHash: params.commitmentHash,
      signature,
      signingKeyFingerprint,
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: trustee.id,
    actorRole: "TRUSTEE",
    action: "TRUSTEE_RELEASE_APPROVED",
    resourceType: "ReleaseApproval",
    resourceId: approval.id,
    outcome: "ALLOWED",
    metadata: {
      examId: exam.id,
      shareIndex: assignedShare.shareIndex,
      signatureSource: hasExternalSignature ? "EXTERNAL_TRUSTEE_KEY" : "DEMO_SERVER_KEY",
    },
  });

  const totalValidApprovals = await prisma.releaseApproval.count({
    where: {
      examId: exam.id,
      commitmentHash: params.commitmentHash,
      revokedAt: null,
    },
  });

  return {
    approval,
    totalValidApprovals,
    requiredApprovals: exam.releasePolicy.requiredApprovals,
    thresholdMet: totalValidApprovals >= exam.releasePolicy.requiredApprovals,
  };
}

export async function reconstructTrusteeMasterSecret(
  examId: string
): Promise<{ kTrustee: Buffer; approvalCount: number }> {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    include: {
      assignmentCommitment: true,
      releasePolicy: true,
      releaseApprovals: {
        where: { revokedAt: null },
        include: {
          trustee: { select: { id: true, role: true, status: true } },
        },
      },
    },
  });

  if (!exam || !exam.assignmentCommitment || !exam.releasePolicy) {
    throw new TrusteeError(
      409,
      "RELEASE_POLICY_MISSING",
      "Exam release policy or commitment missing"
    );
  }

  const commitmentHash = exam.assignmentCommitment.commitmentHash;
  const validApprovals = exam.releaseApprovals.filter(
    (a) =>
      a.commitmentHash === commitmentHash &&
      a.trustee.role === "TRUSTEE" &&
      a.trustee.status === "ACTIVE"
  );

  if (validApprovals.length < exam.releasePolicy.requiredApprovals) {
    throw new TrusteeError(
      403,
      "INSUFFICIENT_TRUSTEE_APPROVALS",
      `Requires ${exam.releasePolicy.requiredApprovals} distinct active trustee approvals; found ${validApprovals.length}`
    );
  }

  const shareRecords = exam.releasePolicy
    .trusteeSharesJson as unknown as EncryptedTrusteeShareRecord[];
  const selectedShares = validApprovals
    .slice(0, exam.releasePolicy.requiredApprovals)
    .map((approval) => {
      const rec = shareRecords.find(
        (s) =>
          s.trusteeId === approval.trusteeId &&
          s.shareIndex === approval.shareIndex
      );
      if (!rec) {
        throw new TrusteeError(
          409,
          "TRUSTEE_SHARE_MISSING",
          `Missing Shamir share for trustee ${approval.trusteeId}`
        );
      }
      return {
        index: rec.shareIndex,
        valueHex: decryptTrusteeShare({
          record: rec,
          examId: exam.id,
          commitmentHash,
        }),
      };
    });

  const kTrustee = combineShares(selectedShares);
  return { kTrustee, approvalCount: validApprovals.length };
}
