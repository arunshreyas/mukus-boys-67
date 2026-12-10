import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAuth } from "@/lib/auth/auth-service";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import { handleApiError } from "@/lib/validation/api";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAuth();
    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_ME",
      resourceType: "User",
      resourceId: actor.id,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      id: actor.id,
      email: actor.email,
      name: actor.name,
      role: actor.role,
      status: actor.status,
      centreId: actor.centreId,
      isSynthetic: actor.isSynthetic,
      identityLinked: actor.identityLinked,
      permissions: ROLE_PERMISSIONS[actor.role],
      redirectTo: resolveRoleRedirectPath(actor.role),
    });
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "GET_ME",
      resourceType: "User",
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "UNAUTHORIZED",
    });
    return handleApiError(err, requestId);
  }
}
