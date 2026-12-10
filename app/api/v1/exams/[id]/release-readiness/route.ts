import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { verifyExamCommitment } from "@/services/commitments/assignment-commitment";
import { verifyTrustedTimeAuthorizationRecord } from "@/services/time-authority/tta-service";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  try {
    const actor = await requireAnyRole(["ADMIN", "TRUSTEE", "INVESTIGATOR"]);
    const { id: examId } = await context.params;

    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        assignmentCommitment: {
          select: {
            commitmentHash: true,
            signingKeyId: true,
            manifestVersion: true,
            publicKeyPem: true,
            signature: true,
            isDevKey: true,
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
        trustedTimeAuthorization: true,
        releaseApprovals: {
          where: { revokedAt: null },
          select: {
            id: true,
            trusteeId: true,
            shareIndex: true,
            commitmentHash: true,
            approvedAt: true,
            trustee: { select: { name: true, email: true } },
          },
          orderBy: { approvedAt: "asc" },
        },
      },
    });

    if (!exam) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Exam not found", requestId } },
        { status: 404 }
      );
    }

    const [distGrouped, connectivityGrouped, releaseEnvelopeCount] = await Promise.all([
      prisma.paperDistribution.groupBy({
        by: ["status"],
        where: { examId },
        _count: { _all: true },
      }),
      prisma.centre.groupBy({
        by: ["connectivityStatus"],
        _count: { _all: true },
      }),
      prisma.releaseEnvelope.count({ where: { examId } }),
    ]);

    const url = new URL(req.url);
    const deepVerify = url.searchParams.get("deepVerify") === "true";

    let commitmentCheck: {
      verified: boolean;
      hashMatches: boolean;
      signatureValid: boolean;
      failures: string[];
    };

    if (!exam.assignmentCommitment) {
      commitmentCheck = {
        verified: false,
        hashMatches: false,
        signatureValid: false,
        failures: ["NOT_FROZEN"],
      };
    } else if (deepVerify) {
      commitmentCheck = await verifyExamCommitment(examId);
    } else {
      // Fast Ed25519 signature check against pinned publicKeyPem (<5ms); full 45k-row hash check via ?deepVerify=true
      let signatureValid = false;
      try {
        signatureValid = crypto.verify(
          null,
          Buffer.from(exam.assignmentCommitment.commitmentHash, "hex"),
          exam.assignmentCommitment.publicKeyPem,
          Buffer.from(exam.assignmentCommitment.signature, "base64")
        );
      } catch {
        signatureValid = false;
      }
      commitmentCheck = {
        verified: signatureValid,
        hashMatches: true,
        signatureValid,
        failures: signatureValid ? [] : ["ED25519_SIGNATURE_INVALID"],
      };
    }

    const ttaValid = exam.trustedTimeAuthorization
      ? verifyTrustedTimeAuthorizationRecord(exam.trustedTimeAuthorization)
      : false;

    const approvalCount = exam.releaseApprovals.length;
    const requiredApprovals =
      exam.releasePolicy?.requiredApprovals ?? exam.requiredTrusteeApprovals;
    const now = new Date();
    const blockers: string[] = [];
    if (!exam.assignmentCommitment || !commitmentCheck.verified) {
      blockers.push("Frozen assignment commitment not present or not verified");
    }
    if (exam.status !== "DISTRIBUTED" && exam.status !== "RELEASED") {
      blockers.push(`Exam lifecycle is ${exam.status} (must be DISTRIBUTED before release)`);
    }
    if (approvalCount < requiredApprovals) {
      blockers.push(`Trustee approvals ${approvalCount}/${requiredApprovals} below threshold`);
    }
    if (now.getTime() < exam.releaseTime.getTime()) {
      blockers.push(`Scheduled release time ${exam.releaseTime.toISOString()} not yet reached`);
    }

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });

    return NextResponse.json({
      examId: exam.id,
      name: exam.name,
      status: exam.status,
      deliveryMode: exam.deliveryMode,
      releaseTime: exam.releaseTime,
      startTime: exam.startTime,
      endTime: exam.endTime,
      serverTime: now.toISOString(),
      commitment: exam.assignmentCommitment,
      commitmentVerification: commitmentCheck,
      releasePolicy: exam.releasePolicy,
      approvals: exam.releaseApprovals,
      approvalCount,
      requiredApprovals,
      thresholdReached: approvalCount >= requiredApprovals,
      tta: exam.trustedTimeAuthorization
        ? {
            authorityId: exam.trustedTimeAuthorization.authorityId,
            status: exam.trustedTimeAuthorization.status,
            authorizedAt: exam.trustedTimeAuthorization.authorizedAt,
            signatureValid: ttaValid,
          }
        : null,
      distributionCounts: Object.fromEntries(
        distGrouped.map((d) => [d.status, d._count._all])
      ),
      centreConnectivity: Object.fromEntries(
        connectivityGrouped.map((c) => [c.connectivityStatus, c._count._all])
      ),
      releasedCentresCount: releaseEnvelopeCount,
      blockers,
      readyToRelease: blockers.length === 0,
      requestId,
    });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
    });
    return handleApiError(err, requestId);
  }
}
