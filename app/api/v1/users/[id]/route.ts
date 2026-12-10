import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("users:read");
    const { id } = await context.params;

    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        status: true,
        centreId: true,
        isSynthetic: true,
        identityLinked: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      return apiError(404, "NOT_FOUND", "User not found", requestId);
    }

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_USER",
      resourceType: "User",
      resourceId: user.id,
      outcome: "ALLOWED",
    });

    return NextResponse.json(user);
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "GET_USER",
      resourceType: "User",
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}
