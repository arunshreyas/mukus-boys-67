import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireCentreRuntimeOperator } from "@/lib/auth/centre-runtime-auth";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";

export async function GET(req: Request, context: { params: Promise<{ examId: string }> }) {
  const requestId = randomUUID();
  try {
    const actor = await requireCentreRuntimeOperator(req);
    const { examId } = await context.params;
    if (!actor.centreId) return apiError(403, "CENTRE_REQUIRED", "Assigned centre required", requestId);

    // A polling hint only. The release endpoint still verifies the signed
    // commitment, the threshold shares, and the independent time authority.
    const assignment = await prisma.examCentre.findUnique({
      where: { examId_centreId: { examId, centreId: actor.centreId } },
      select: {
        exam: {
          select: {
            status: true,
            releaseTime: true,
            requiredTrusteeApprovals: true,
            assignmentCommitment: { select: { commitmentHash: true } },
            releaseApprovals: {
              where: { revokedAt: null, trustee: { role: "TRUSTEE", status: "ACTIVE" } },
              select: { commitmentHash: true },
            },
          },
        },
      },
    });
    const exam = assignment?.exam;
    const ready = Boolean(exam?.assignmentCommitment &&
      ["DISTRIBUTED", "RELEASED"].includes(exam.status) &&
      Date.now() >= exam.releaseTime.getTime() &&
      exam.releaseApprovals.filter((approval) =>
        approval.commitmentHash === exam.assignmentCommitment?.commitmentHash
      ).length >= exam.requiredTrusteeApprovals);

    return NextResponse.json({ ready }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error, requestId);
  }
}
