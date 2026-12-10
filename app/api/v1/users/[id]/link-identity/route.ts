import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import {
  apiError,
  handleApiError,
  linkIdentitySchema,
} from "@/lib/validation/api";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("users:link_identity");
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = linkIdentitySchema.safeParse(body);

    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid clerkId", requestId);
    }

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      return apiError(404, "NOT_FOUND", "User not found", requestId);
    }
    if (target.role === "TRUSTEE" || target.role === "ADMIN") {
      return apiError(
        403,
        "TRUSTEE_GOVERNANCE_PROTECTED",
        "Voting TRUSTEE identities can only be linked via infrastructure bootstrap",
        requestId
      );
    }

    const existingClerk = await prisma.user.findUnique({
      where: { clerkId: parsed.data.clerkId },
    });
    if (existingClerk && existingClerk.id !== id) {
      return apiError(409, "DUPLICATE_CLERK_ID", "Clerk identity is already linked to another user", requestId);
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        clerkId: parsed.data.clerkId,
        identityLinked: true,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        status: true,
        isSynthetic: true,
        identityLinked: true,
        updatedAt: true,
      },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "LINK_CLERK_IDENTITY",
      resourceType: "User",
      resourceId: id,
      outcome: "ALLOWED",
    });

    return NextResponse.json(updated);
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "LINK_CLERK_IDENTITY",
      resourceType: "User",
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}
