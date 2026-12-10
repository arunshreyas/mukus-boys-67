import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireCentreAccess, requireRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import { deriveEffectiveConnectivityStatus } from "@/services/centres/connectivity";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return apiError(403, "NO_ASSIGNED_CENTRE", "Centre operator has no assigned centre", requestId);
    }

    await requireCentreAccess(actor.centreId);

    const centre = await prisma.centre.findUnique({
      where: { id: actor.centreId },
      select: {
        id: true,
        code: true,
        name: true,
        registeredLocation: true,
        publicKey: true,
        keyVersion: true,
        lastHeartbeat: true,
        connectivityStatus: true,
        connectivitySource: true,
        connectivityUpdatedAt: true,
        offlineSince: true,
        status: true,
      },
    });

    if (!centre) {
      return apiError(404, "CENTRE_NOT_FOUND", "Assigned centre not found", requestId);
    }

    const effectiveConnectivityStatus = deriveEffectiveConnectivityStatus(centre);

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_MY_CENTRE",
      resourceType: "Centre",
      resourceId: centre.id,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      ...centre,
      effectiveConnectivityStatus,
    });
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "GET_MY_CENTRE",
      resourceType: "Centre",
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}
