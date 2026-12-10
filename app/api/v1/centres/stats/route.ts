import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { getConnectivityStats } from "@/services/centres/connectivity";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole(["ADMIN", "TRUSTEE", "INVESTIGATOR"]);
    const stats = await getConnectivityStats();

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_CENTRE_CONNECTIVITY_STATS",
      resourceType: "Centre",
      outcome: "ALLOWED",
    });

    return NextResponse.json(stats);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
