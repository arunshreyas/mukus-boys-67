import { requireCentreRuntimeOperator } from "@/lib/auth/centre-runtime-auth";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import { exportCentreScopedPreDistributionBundle } from "@/services/candidates/roster-service";

export async function GET(
  req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireCentreRuntimeOperator(req);
    if (!actor.centreId) {
      return apiError(403, "CENTRE_REQUIRED", "Centre operator has no assigned centre", requestId);
    }
    const { examId } = await context.params;
    const distribution = await prisma.paperDistribution.findUnique({
      where: { examId_centreId: { examId, centreId: actor.centreId } },
      select: { exam: { select: { status: true } } },
    });
    if (!distribution || !["DISTRIBUTED", "RELEASED", "IN_PROGRESS"].includes(distribution.exam.status)) {
      return apiError(409, "PACKAGE_NOT_AVAILABLE", "Encrypted package is awaiting distribution", requestId);
    }
    const bundle = await exportCentreScopedPreDistributionBundle({
      examId,
      centreId: actor.centreId,
      actorId: actor.id,
      requestId,
    });
    return NextResponse.json({ bundle, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
