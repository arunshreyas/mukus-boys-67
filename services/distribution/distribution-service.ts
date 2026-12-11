import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { assertValidExamTransition } from "@/services/exams/lifecycle";
import { verifyEncryptedPackageIntegrity } from "@/services/crypto/paper-package";

export class DistributionError extends Error {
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
 * Makes all 500 encrypted packages AVAILABLE for pre-download by all centres,
 * regardless of current online/offline connectivity.
 */
export async function prepareExamDistribution(params: {
  examId: string;
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
  });
  if (!exam) {
    throw new DistributionError(404, "EXAM_NOT_FOUND", "Examination not found");
  }
  assertValidExamTransition(exam.status, "DISTRIBUTED");

  const packages = await prisma.encryptedPaperPackage.findMany({
    where: { examId: exam.id },
    select: { id: true, centreId: true },
  });
  if (packages.length !== 500 || new Set(packages.map((pkg) => pkg.centreId)).size !== 500) {
    throw new DistributionError(
      409,
      "INCOMPLETE_ENCRYPTED_BATCH",
      "Distribution requires an encrypted package for each of the 500 centres"
    );
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const transitioned = await tx.exam.updateMany({
      where: { id: exam.id, status: "ENCRYPTED" },
      data: { status: "DISTRIBUTED" },
    });
    if (transitioned.count !== 1) {
      throw new DistributionError(409, "DISTRIBUTION_STATE_CHANGED", "Examination state changed during distribution");
    }

    await tx.paperDistribution.createMany({
      data: packages.map((pkg) => ({
        examId: exam.id,
        centreId: pkg.centreId,
        packageId: pkg.id,
        status: "AVAILABLE",
        availableAt: now,
      })),
      skipDuplicates: true,
    });
  }, { timeout: 60_000 });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    action: "EXAM_PACKAGES_DISTRIBUTED",
    resourceType: "Exam",
    resourceId: exam.id,
    outcome: "ALLOWED",
    metadata: {
      packageCount: packages.length,
    },
  });

  return {
    examId: exam.id,
    distributedCount: packages.length,
    availableAt: now.toISOString(),
  };
}

export async function getCentrePackageForDownload(params: {
  examId: string;
  centreId: string;
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const pkg = await prisma.encryptedPaperPackage.findFirst({
    where: { examId: params.examId, centreId: params.centreId },
    orderBy: { packageVersion: "desc" },
  });
  if (!pkg) {
    throw new DistributionError(
      404,
      "PACKAGE_NOT_FOUND",
      "Encrypted package not found for this centre and examination"
    );
  }

  const integrity = verifyEncryptedPackageIntegrity(pkg);
  if (!integrity.valid) {
    throw new DistributionError(
      422,
      integrity.reason ?? "PACKAGE_CORRUPTED",
      "Encrypted package failed server integrity check before download"
    );
  }

  const now = new Date();
  const key = { examId: params.examId, centreId: params.centreId };
  const dist = await prisma.$transaction(async (tx) => {
    const distribution = await tx.paperDistribution.findUnique({
      where: { examId_centreId: key },
    });
    if (!distribution || distribution.packageId !== pkg.id) {
      throw new DistributionError(409, "PACKAGE_NOT_AVAILABLE", "Package is awaiting distribution");
    }
    await tx.paperDistribution.updateMany({
      where: { id: distribution.id, status: { not: "VERIFIED" } },
      data: { status: "DOWNLOADED", downloadedAt: now, downloadAttempts: { increment: 1 } },
    });
    return tx.paperDistribution.findUniqueOrThrow({ where: { id: distribution.id } });
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    action: "CENTRE_PACKAGE_DOWNLOADED",
    resourceType: "EncryptedPaperPackage",
    resourceId: pkg.id,
    outcome: "ALLOWED",
    metadata: {
      examId: params.examId,
      centreId: params.centreId,
      packageVersion: pkg.packageVersion,
    },
  });

  return { pkg, distribution: dist };
}

export async function acknowledgeCentrePackage(params: {
  examId: string;
  centreId: string;
  actorId: string;
  verified: boolean;
  packageId?: string;
  failureReason?: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const dist = await prisma.paperDistribution.findUnique({
    where: {
      examId_centreId: { examId: params.examId, centreId: params.centreId },
    },
  });
  if (!dist) {
    throw new DistributionError(
      404,
      "DISTRIBUTION_NOT_FOUND",
      "Distribution record not found for centre"
    );
  }

  if (params.packageId && params.packageId !== dist.packageId) {
    throw new DistributionError(409, "PACKAGE_MISMATCH", "Acknowledgement refers to a different package");
  }
  const now = new Date();
  const updated = await prisma.paperDistribution.update({
    where: { id: dist.id },
    data: params.verified
      ? {
          status: "VERIFIED",
          verifiedAt: dist.verifiedAt ?? now,
          acknowledgedAt: dist.acknowledgedAt ?? now,
          failureReason: null,
        }
      : {
          status: "FAILED",
          acknowledgedAt: now,
          failureReason: params.failureReason ?? "VERIFICATION_FAILED",
        },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    action: params.verified
      ? "CENTRE_PACKAGE_VERIFIED"
      : "CENTRE_PACKAGE_VERIFICATION_FAILED",
    resourceType: "PaperDistribution",
    resourceId: updated.id,
    outcome: params.verified ? "ALLOWED" : "DENIED",
    reasonCode: params.failureReason ?? null,
    metadata: {
      examId: params.examId,
      centreId: params.centreId,
    },
  });

  return updated;
}

export async function getExamDistributionStats(examId: string) {
  const grouped = await prisma.paperDistribution.groupBy({
    by: ["status"],
    where: { examId },
    _count: { _all: true },
  });
  const counts: Record<string, number> = {
    PENDING: 0,
    AVAILABLE: 0,
    DOWNLOADING: 0,
    DOWNLOADED: 0,
    VERIFIED: 0,
    FAILED: 0,
  };
  let total = 0;
  for (const row of grouped) {
    counts[row.status] = row._count._all;
    total += row._count._all;
  }
  return { examId, total, counts };
}
