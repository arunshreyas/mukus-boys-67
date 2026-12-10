import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireRole } from "@/lib/auth/auth-service";
import { apiError, handleApiError } from "@/lib/validation/api";
import { simulateConnectivity } from "@/services/centres/connectivity";

const simulateSchema = z.object({
  seed: z.string().trim().min(1).max(128).optional(),
  offlineCount: z.number().int().min(0).max(500).default(100),
});

/**
 * Development-only connectivity simulation trigger.
 */
export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    if (process.env.NODE_ENV === "production") {
      return apiError(403, "SIMULATION_DISABLED_IN_PRODUCTION", "Simulation is restricted to development environments", requestId);
    }

    const actor = await requireRole("TRUSTEE");
    const body = await req.json().catch(() => ({}));
    const parsed = simulateSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const result = await simulateConnectivity({
      seed: parsed.data.seed,
      offlineCount: parsed.data.offlineCount,
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "SIMULATE_CENTRE_CONNECTIVITY",
      resourceType: "Centre",
      outcome: "ALLOWED",
      metadata: { seed: result.seed, offline: result.offline, online: result.online },
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
