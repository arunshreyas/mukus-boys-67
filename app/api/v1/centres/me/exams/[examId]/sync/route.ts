import { requireCentreRuntimeOperator } from "@/lib/auth/centre-runtime-auth";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { apiError, handleApiError } from "@/lib/validation/api";
import { ingestCentreSyncBundle } from "@/services/centre-runtime/sync-service";
import { centreSyncSchema } from "@/services/centre-runtime/sync-validation";
import type { CentreSyncBundle } from "@/services/centre-runtime/local-lan-server";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireCentreRuntimeOperator(req);
    if (!actor.centreId) {
      return apiError(403, "CENTRE_REQUIRED", "Centre operator has no assigned centre", requestId);
    }
    const { examId } = await context.params;
    const body: unknown = await req.json().catch(() => null);
    const bundle = body && typeof body === "object" && "bundle" in body ? body.bundle : body;
    if (!centreSyncSchema.safeParse(bundle).success) {
      return apiError(422, "VALIDATION_ERROR", "Valid CentreSyncBundle payload is required", requestId);
    }

    const result = await ingestCentreSyncBundle({
      examId,
      centreId: actor.centreId,
      actorId: actor.id,
      bundle: bundle as CentreSyncBundle,
      requestId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
