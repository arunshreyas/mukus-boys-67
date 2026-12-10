import type { UserRole } from "@/app/generated/prisma/client";

export type Permission =
  | "users:read"
  | "users:provision"
  | "users:manage_status"
  | "users:link_identity"
  | "questions:list_meta"
  | "questions:manage_own"
  | "questions:preview"
  | "centres:read_own"
  | "centres:read_all"
  | "exams:configure"
  | "release:approve"
  | "investigations:manage"
  | "attempts:own";

/**
 * Centralised deny-by-default 5-role RBAC permissions matrix.
 * Examination operational governance is consolidated into TRUSTEE, while
 * cryptographic release remains dual-gated by 3-of-5 distinct TRUSTEE Shamir
 * approvals + Independent Trusted-Time Authority (TTA) at release time T.
 * Legacy ADMIN holds zero operational permissions and is kept only for historical DB compatibility.
 */
export const ROLE_PERMISSIONS: Readonly<Record<UserRole, readonly Permission[]>> = {
  ADMIN: [],
  TRUSTEE: [
    "users:read",
    "users:provision",
    "users:manage_status",
    "users:link_identity",
    "questions:list_meta",
    "questions:preview",
    "centres:read_all",
    "exams:configure",
    "release:approve",
  ],
  SETTER: ["questions:list_meta", "questions:manage_own", "questions:preview"],
  CENTRE_OPERATOR: ["centres:read_own"],
  INVESTIGATOR: ["questions:list_meta", "investigations:manage"],
  STUDENT: ["attempts:own"],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export interface ActorIdentity {
  id: string;
  clerkId: string | null;
  email: string | null;
  name: string;
  role: UserRole;
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "DISABLED";
  centreId: string | null;
  isSynthetic: boolean;
  identityLinked: boolean;
}

export function canAccessCentre(actor: ActorIdentity, targetCentreId: string): boolean {
  if (actor.role === "TRUSTEE") return true;
  if (actor.role === "CENTRE_OPERATOR") {
    return Boolean(actor.centreId && actor.centreId === targetCentreId);
  }
  return false;
}

export function canAccessQuestion(
  actor: ActorIdentity,
  questionSetterId: string,
  options: { mutate?: boolean; isFrozen?: boolean } = {}
): boolean {
  if (actor.role === "SETTER") {
    if (actor.id !== questionSetterId) return false;
    if (options.mutate && options.isFrozen) return false;
    return true;
  }
  if (!options.mutate && (actor.role === "TRUSTEE" || actor.role === "INVESTIGATOR")) {
    return true;
  }
  return false;
}
