import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import { listCentreRoster } from "@/services/candidates/roster-service";
import { listCentreWorkstations } from "@/services/workstations/workstation-service";

export async function GET(
  _req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return apiError(403, "CENTRE_REQUIRED", "Centre operator has no assigned centre", requestId);
    }
    const { examId } = await context.params;
    const [candidates, workstations, runtime, syncRecords] = await Promise.all([
      listCentreRoster(examId, actor.centreId),
      listCentreWorkstations({ centreId: actor.centreId, examId }),
      prisma.centreExamRuntime.findUnique({
        where: { examId_centreId: { examId, centreId: actor.centreId } },
      }),
      prisma.synchronisationRecord.findMany({
        where: { examId, centreId: actor.centreId },
        orderBy: { receivedAt: "desc" },
        take: 10,
      }),
    ]);

    return NextResponse.json({
      examId,
      centreId: actor.centreId,
      candidates,
      workstations,
      runtime,
      syncRecords,
      requestId,
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
