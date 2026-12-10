import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { startRequestTelemetry } from "@/lib/audit/request-logger";

/**
 * Trustee-only non-secret governance overview:
 * - Pending/upcoming releases with frozen commitments
 * - Current 3-of-5 Shamir approval progress
 * - Trustee's own past approval decisions
 * - Distribution & TTA readiness counts
 * Never exposes question plaintext, paper mappings, or answer keys.
 */
export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);

  try {
    const actor = await requireRole("TRUSTEE");

    const [
      exams,
      myApprovals,
      incidents,
      registeredWorkstations,
      registeredCandidates,
      activeSessions,
      submittedAttempts,
      pendingOfflineSyncCentres,
      evaluatedResults,
      publishedResults,
    ] = await Promise.all([
      prisma.exam.findMany({
        orderBy: { releaseTime: "asc" },
        select: {
          id: true,
          name: true,
          deliveryMode: true,
          status: true,
          releaseTime: true,
          startTime: true,
          endTime: true,
          requiredTrusteeApprovals: true,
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
              requiredApprovals: true,
              totalTrustees: true,
              protocolVersion: true,
              trustedTimeAuthorityId: true,
            },
          },
          trustedTimeAuthorization: {
            select: {
              status: true,
              authorizedAt: true,
              authorityId: true,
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
              id: true,
              trusteeId: true,
              shareIndex: true,
              commitmentHash: true,
              approvedAt: true,
              trustee: { select: { name: true } },
            },
          },
          _count: {
            select: { encryptedPackages: true, paperDistributions: true },
          },
        },
      }),
      prisma.releaseApproval.findMany({
        where: { trusteeId: actor.id },
        orderBy: { approvedAt: "desc" },
        select: {
          id: true,
          examId: true,
          shareIndex: true,
          commitmentHash: true,
          signingKeyFingerprint: true,
          approvedAt: true,
          revokedAt: true,
          exam: { select: { name: true, status: true, releaseTime: true } },
        },
      }),
      prisma.securityIncident.findMany({
        orderBy: { detectedAt: "desc" },
        take: 15,
        select: {
          id: true,
          incidentType: true,
          severity: true,
          status: true,
          examId: true,
          description: true,
          detectedAt: true,
        },
      }),
      prisma.workstation.count({ where: { registrationStatus: "REGISTERED" } }),
      prisma.examCandidate.count(),
      prisma.candidateAttempt.count({ where: { attemptStatus: "IN_PROGRESS" } }),
      prisma.candidateAttempt.count({
        where: { attemptStatus: { in: ["SUBMITTED", "AUTO_SUBMITTED", "EVALUATED"] } },
      }),
      prisma.centreExamRuntime.count({
        where: { status: { in: ["PRE_STAGED", "UNLOCKED", "EXAM_ACTIVE", "SYNC_PENDING"] } },
      }),
      prisma.candidateResult.count(),
      prisma.candidateResult.count({ where: { publicationStatus: "PUBLISHED" } }),
    ]);

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      trustee: { id: actor.id, name: actor.name, email: actor.email },
      exams: exams.map((ex) => {
        const myForExam = ex.releaseApprovals.find(
          (a) =>
            a.trusteeId === actor.id &&
            a.commitmentHash === ex.assignmentCommitment?.commitmentHash
        );
        const required = ex.releasePolicy?.requiredApprovals ?? ex.requiredTrusteeApprovals;
        return {
          ...ex,
          approvalCount: ex.releaseApprovals.length,
          requiredApprovals: required,
          thresholdReached: ex.releaseApprovals.length >= required,
          iHaveApprovedCurrentCommitment: Boolean(myForExam),
        };
      }),
      myApprovals,
      incidents,
      infrastructure: {
        totalCentres: 500,
        seatsPerCentre: 50,
        totalSeats: 25_000,
        registeredWorkstations,
        registeredCandidates,
        activeSessions,
        submittedAttempts,
        pendingOfflineSyncCentres,
        evaluatedResults,
        publishedResults,
      },
      requestId,
    });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}
