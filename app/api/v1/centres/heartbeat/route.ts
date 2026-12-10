import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireCentreAccess, requireRole } from "@/lib/auth/auth-service";
import { apiError, handleApiError } from "@/lib/validation/api";
import {
  DEFAULT_HEARTBEAT_INTERVAL_SECONDS,
  DEFAULT_OFFLINE_TIMEOUT_SECONDS,
  recordHeartbeat,
} from "@/services/centres/connectivity";

/**
 * Authenticated heartbeat for a CENTRE_OPERATOR's own assigned centre.
 * Never trusts client-supplied centreId and never grants decryption/release access.
 */
export async function POST() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return apiError(403, "NO_ASSIGNED_CENTRE", "Centre operator has no assigned centre", requestId);
    }

    await requireCentreAccess(actor.centreId);
    const updated = await recordHeartbeat(actor.centreId);

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "CENTRE_HEARTBEAT",
      resourceType: "Centre",
      resourceId: actor.centreId,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      ...updated,
      heartbeatIntervalSeconds: DEFAULT_HEARTBEAT_INTERVAL_SECONDS,
      offlineTimeoutSeconds: DEFAULT_OFFLINE_TIMEOUT_SECONDS,
    });
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "CENTRE_HEARTBEAT",
      resourceType: "Centre",
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}
