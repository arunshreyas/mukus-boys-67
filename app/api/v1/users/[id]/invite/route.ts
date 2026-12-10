import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/auth-service";
import {
  apiError,
  handleApiError,
  issueInvitationSchema,
} from "@/lib/validation/api";
import { createPrivilegedInvitation } from "@/services/auth/invitations";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("users:link_identity");
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = issueInvitationSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const result = await createPrivilegedInvitation({
      targetUserId: id,
      invitedEmail: parsed.data.invitedEmail,
      issuedByAdminId: actor.id,
      ttlHours: parsed.data.ttlHours,
      requestId,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
