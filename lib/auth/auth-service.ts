import { auth, currentUser } from "@clerk/nextjs/server";
import type { UserRole } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  canAccessCentre,
  canAccessQuestion,
  hasPermission,
  type ActorIdentity,
  type Permission,
} from "@/lib/auth/permissions";

export class AuthError extends Error {
  readonly status: 401 | 403;
  readonly code: string;

  constructor(status: 401 | 403, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function assertActiveIdentity(user: ActorIdentity | null, clerkUserId: string | null): ActorIdentity {
  if (!clerkUserId) {
    throw new AuthError(401, "UNAUTHENTICATED", "Authentication required");
  }
  if (!user) {
    throw new AuthError(403, "USER_NOT_PROVISIONED", "User is not provisioned in GHOST PAPER");
  }
  if (user.isSynthetic && !user.identityLinked) {
    throw new AuthError(403, "UNLINKED_SYNTHETIC_IDENTITY", "Unlinked synthetic identities cannot authenticate");
  }
  if (user.status === "SUSPENDED") {
    throw new AuthError(403, "ACCOUNT_SUSPENDED", "Account is suspended");
  }
  if (user.status === "DISABLED") {
    throw new AuthError(403, "ACCOUNT_DISABLED", "Account is disabled");
  }
  if (user.status === "PENDING") {
    throw new AuthError(403, "ACCOUNT_PENDING", "Account is pending trustee activation");
  }
  if (user.role === "ADMIN") {
    throw new AuthError(
      403,
      "LEGACY_ADMIN_RETIRED",
      "Standalone ADMIN role has been retired; examination governance belongs to the five TRUSTEE accounts"
    );
  }
  return user;
}

export async function resolveUserByClerkId(clerkUserId: string): Promise<ActorIdentity | null> {
  const user = await prisma.user.findUnique({
    where: { clerkId: clerkUserId },
    select: {
      id: true,
      clerkId: true,
      email: true,
      name: true,
      role: true,
      status: true,
      centreId: true,
      isSynthetic: true,
      identityLinked: true,
    },
  });
  return user;
}

export async function provisionDefaultStudentFromClerk(
  clerkUserId: string
): Promise<ActorIdentity | null> {
  const clerkUser = await currentUser();
  if (!clerkUser || clerkUser.id !== clerkUserId) {
    return null;
  }

  const email =
    clerkUser.primaryEmailAddress?.emailAddress?.toLowerCase() ??
    clerkUser.emailAddresses?.[0]?.emailAddress?.toLowerCase() ??
    null;

  // Never allow a public signup to claim or collide with an existing provisioned/privileged account
  if (email) {
    const emailOwner = await prisma.user.findUnique({ where: { email } });
    if (emailOwner) {
      throw new AuthError(
        403,
        "EMAIL_RESERVED",
        "This email belongs to an existing provisioned account; use your invitation link or contact an administrator"
      );
    }
  }

  const name =
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ").trim() ||
    email ||
    "Student User";

  try {
    return await prisma.user.create({
      data: {
        clerkId: clerkUserId,
        email,
        name,
        role: "STUDENT",
        status: "ACTIVE",
        isSynthetic: false,
        identityLinked: true,
      },
      select: {
        id: true,
        clerkId: true,
        email: true,
        name: true,
        role: true,
        status: true,
        centreId: true,
        isSynthetic: true,
        identityLinked: true,
      },
    });
  } catch (err) {
    // Handle concurrent first-login provisioning race conditions idempotently
    if (err && typeof err === "object" && "code" in err && err.code === "P2002") {
      const winner = await resolveUserByClerkId(clerkUserId);
      if (winner) return winner;
      if (email) {
        const emailOwner = await prisma.user.findUnique({ where: { email } });
        if (emailOwner && emailOwner.clerkId !== clerkUserId) {
          throw new AuthError(
            403,
            "EMAIL_RESERVED",
            "This email belongs to an existing provisioned account; use your invitation link or contact an administrator"
          );
        }
      }
    }
    throw err;
  }
}

export async function getCurrentUser(): Promise<ActorIdentity | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const existing = await resolveUserByClerkId(userId);
  if (existing) return existing;
  return provisionDefaultStudentFromClerk(userId);
}

export async function requireAuth(): Promise<ActorIdentity> {
  const { userId } = await auth();
  if (!userId) {
    throw new AuthError(401, "UNAUTHENTICATED", "Authentication required");
  }
  const user =
    (await resolveUserByClerkId(userId)) ??
    (await provisionDefaultStudentFromClerk(userId));
  return assertActiveIdentity(user, userId);
}

export async function requireActiveUser(): Promise<ActorIdentity> {
  return requireAuth();
}

export async function requireRole(role: UserRole): Promise<ActorIdentity> {
  const user = await requireAuth();
  if (user.role !== role) {
    throw new AuthError(403, "FORBIDDEN_ROLE", `Role ${role} required`);
  }
  return user;
}

export async function requireAnyRole(roles: readonly UserRole[]): Promise<ActorIdentity> {
  const user = await requireAuth();
  if (!roles.includes(user.role)) {
    throw new AuthError(403, "FORBIDDEN_ROLE", "Insufficient role permissions");
  }
  return user;
}

export async function requirePermission(permission: Permission): Promise<ActorIdentity> {
  const user = await requireAuth();
  if (!hasPermission(user.role, permission)) {
    throw new AuthError(403, "FORBIDDEN_PERMISSION", `Missing permission: ${permission}`);
  }
  return user;
}

export async function requireCentreAccess(targetCentreId: string): Promise<ActorIdentity> {
  const user = await requireAuth();
  if (!canAccessCentre(user, targetCentreId)) {
    throw new AuthError(403, "FORBIDDEN_CENTRE_ACCESS", "Access denied for this centre");
  }
  return user;
}

export async function requireResourceAccess(
  resourceType: "QUESTION" | "CENTRE",
  resource: { ownerId?: string; centreId?: string; mutate?: boolean; isFrozen?: boolean }
): Promise<ActorIdentity> {
  const user = await requireAuth();
  if (resourceType === "CENTRE") {
    if (!resource.centreId || !canAccessCentre(user, resource.centreId)) {
      throw new AuthError(403, "FORBIDDEN_CENTRE_ACCESS", "Access denied for this centre");
    }
    return user;
  }
  if (resourceType === "QUESTION") {
    if (
      !resource.ownerId ||
      !canAccessQuestion(user, resource.ownerId, {
        mutate: resource.mutate,
        isFrozen: resource.isFrozen,
      })
    ) {
      throw new AuthError(403, "FORBIDDEN_RESOURCE_ACCESS", "Access denied for this question");
    }
    return user;
  }
  throw new AuthError(403, "FORBIDDEN", "Unknown resource type");
}
