import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { apiError, handleApiError } from "@/lib/validation/api";
import { exportCentreScopedPreDistributionBundle } from "@/services/candidates/roster-service";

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
