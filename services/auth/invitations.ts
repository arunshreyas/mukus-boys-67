import crypto from "node:crypto";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { AuthError } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";

export function hashInvitationToken(rawToken: string): string {
  return crypto
    .createHash("sha256")
    .update(`gp:invite:v1:${rawToken}`, "utf8")
    .digest("hex");
}

export async function createPrivilegedInvitation(params: {
  targetUserId: string;
  invitedEmail: string;
  issuedByAdminId: string;
  ttlHours?: number;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const targetUser = await prisma.user.findUnique({
    where: { id: params.targetUserId },
  });

  if (!targetUser) {
    throw new AuthError(403, "USER_NOT_FOUND", "Target user does not exist");
  }
  if (targetUser.role === "STUDENT" || targetUser.role === "ADMIN") {
    throw new AuthError(
      403,
      "PRIVILEGED_ROLE_REQUIRED",
      "Invitations cannot be issued for STUDENT or retired ADMIN accounts"
    );
  }
  if (targetUser.role === "TRUSTEE") {
    throw new AuthError(
      403,
      "TRUSTEE_GOVERNANCE_PROTECTED",
      "Voting TRUSTEE identities are provisioned via infrastructure bootstrap only"
    );
  }
  if (targetUser.clerkId && targetUser.identityLinked) {
    throw new AuthError(
      403,
      "IDENTITY_ALREADY_LINKED",
      "Target user already has a linked Clerk identity"
    );
  }

  const normalizedEmail = params.invitedEmail.trim().toLowerCase();
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashInvitationToken(rawToken);
  const expiresAt = new Date(Date.now() + (params.ttlHours ?? 72) * 3600_000);

  // Revoke prior pending invitations for this user and create a fresh one
  const invitation = await prisma.$transaction(async (tx) => {
    await tx.privilegedInvitation.updateMany({
      where: { userId: targetUser.id, status: "PENDING" },
      data: { status: "REVOKED" },
    });

    return tx.privilegedInvitation.create({
      data: {
        userId: targetUser.id,
        intendedRole: targetUser.role,
        invitedEmail: normalizedEmail,
        tokenHash,
        invitedBy: params.issuedByAdminId,
        status: "PENDING",
        expiresAt,
      },
    });
  });

  await recordAuditEvent({
    requestId,
    actorId: params.issuedByAdminId,
    actorRole: "TRUSTEE",
    action: "ISSUE_PRIVILEGED_INVITATION",
    resourceType: "PrivilegedInvitation",
    resourceId: invitation.id,
    outcome: "ALLOWED",
    metadata: { intendedRole: targetUser.role, targetUserId: targetUser.id },
  });

  return {
    invitationId: invitation.id,
    targetUserId: targetUser.id,
    intendedRole: invitation.intendedRole,
    invitedEmail: invitation.invitedEmail,
    expiresAt: invitation.expiresAt,
    /** Returned once for out-of-band administrator delivery; only hash is persisted */
    oneTimeToken: rawToken,
  };
}

export function verifyInvitationAcceptanceEligibility(params: {
  invitation: {
    status: string;
    expiresAt: Date;
    invitedEmail: string;
    intendedRole: string;
  } | null;
  targetUserRole: string;
  authenticatedEmail: string | null;
  now?: Date;
}): void {
  const now = params.now ?? new Date();
  const inv = params.invitation;

  if (!inv) {
    throw new AuthError(403, "INVALID_INVITATION", "Invitation token is invalid");
  }
  if (inv.status !== "PENDING") {
    throw new AuthError(403, "INVITATION_NOT_PENDING", `Invitation is ${inv.status}`);
  }
  if (inv.expiresAt <= now) {
    throw new AuthError(403, "INVITATION_EXPIRED", "Invitation token has expired");
  }
  if (!params.authenticatedEmail) {
    throw new AuthError(403, "EMAIL_REQUIRED", "Verified Clerk email is required to accept invitation");
  }
  if (params.authenticatedEmail.trim().toLowerCase() !== inv.invitedEmail.toLowerCase()) {
    throw new AuthError(403, "INVITATION_EMAIL_MISMATCH", "Authenticated email does not match invitation");
  }
  if (
    params.targetUserRole !== inv.intendedRole ||
    params.targetUserRole === "STUDENT" ||
    params.targetUserRole === "ADMIN"
  ) {
    throw new AuthError(403, "INVITATION_ROLE_MISMATCH", "Target user role does not match active governance policy");
  }
}

export async function acceptPrivilegedInvitation(params: {
  rawToken: string;
  clerkId: string;
  authenticatedEmail: string | null;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const tokenHash = hashInvitationToken(params.rawToken);

  const invitation = await prisma.privilegedInvitation.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  verifyInvitationAcceptanceEligibility({
    invitation,
    targetUserRole: invitation?.user.role ?? "",
    authenticatedEmail: params.authenticatedEmail,
  });

  // Prevent duplicate Clerk or application identities
  const existingClerkHolder = await prisma.user.findUnique({
    where: { clerkId: params.clerkId },
  });
  if (existingClerkHolder && existingClerkHolder.id !== invitation!.userId) {
    // If the user previously signed up via public signup as a PENDING STUDENT, do NOT silently merge or escalate; reject!
    throw new AuthError(
      403,
      "CLERK_IDENTITY_ALREADY_BOUND",
      "This Clerk identity is already bound to another application account"
    );
  }

  const now = new Date();
  const updatedUser = await prisma.$transaction(async (tx) => {
    await tx.privilegedInvitation.update({
      where: { id: invitation!.id },
      data: {
        status: "ACCEPTED",
        acceptedAt: now,
        acceptedClerkId: params.clerkId,
      },
    });

    return tx.user.update({
      where: { id: invitation!.userId },
      data: {
        clerkId: params.clerkId,
        identityLinked: true,
        status: "ACTIVE",
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        status: true,
        centreId: true,
        identityLinked: true,
      },
    });
  });

  await recordAuditEvent({
    requestId,
    actorId: updatedUser.id,
    actorRole: updatedUser.role,
    action: "ACCEPT_PRIVILEGED_INVITATION",
    resourceType: "PrivilegedInvitation",
    resourceId: invitation!.id,
    outcome: "ALLOWED",
  });

  return updatedUser;
}
