import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import {
  apiError,
  handleApiError,
  updateUserStatusSchema,
} from "@/lib/validation/api";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("users:manage_status");
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = updateUserStatusSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid status", requestId);
    }

    if (actor.id === id && parsed.data.status !== "ACTIVE") {
      return apiError(409, "SELF_LOCKOUT_PREVENTED", "Trustees cannot suspend or disable their own account", requestId);
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      return apiError(404, "NOT_FOUND", "User not found", requestId);
    }
    if (target.role === "TRUSTEE" || target.role === "ADMIN") {
      return apiError(
        403,
        "TRUSTEE_GOVERNANCE_PROTECTED",
        "Voting TRUSTEE identities and retired ADMIN records cannot be modified via ordinary user management",
        requestId
      );
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { status: parsed.data.status },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        status: true,
        updatedAt: true,
      },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "UPDATE_USER_STATUS",
      resourceType: "User",
      resourceId: id,
      outcome: "ALLOWED",
      metadata: { previousStatus: target.status, nextStatus: updated.status },
    });

    return NextResponse.json(updated);
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "UPDATE_USER_STATUS",
      resourceType: "User",
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}
