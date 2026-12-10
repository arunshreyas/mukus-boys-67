import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole, requireCentreAccess } from "@/lib/auth/auth-service";
import { apiError, handleApiError } from "@/lib/validation/api";
import { getCentreConnectivity } from "@/services/centres/connectivity";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole(["TRUSTEE", "INVESTIGATOR", "CENTRE_OPERATOR"]);
    const { id } = await context.params;

    if (actor.role === "CENTRE_OPERATOR") {
      await requireCentreAccess(id);
    }

    const info = await getCentreConnectivity(id);
    if (!info) {
      return apiError(404, "NOT_FOUND", "Centre not found", requestId);
    }

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_CENTRE_CONNECTIVITY",
      resourceType: "Centre",
      resourceId: id,
      outcome: "ALLOWED",
    });

    return NextResponse.json(info);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
