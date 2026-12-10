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
 * Centralised deny-by-default RBAC permissions matrix.
 * Mirrors AGENTS.md Section 4 boundaries.
 */
export const ROLE_PERMISSIONS: Readonly<Record<UserRole, readonly Permission[]>> = {
  ADMIN: [
    "users:read",
    "users:provision",
    "users:manage_status",
    "users:link_identity",
    "questions:list_meta",
    "questions:preview",
    "centres:read_all",
    "exams:configure",
  ],
  SETTER: ["questions:list_meta", "questions:manage_own", "questions:preview"],
  TRUSTEE: ["release:approve"],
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
  if (actor.role === "ADMIN") return true;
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
  if (!options.mutate && (actor.role === "ADMIN" || actor.role === "INVESTIGATOR")) {
    return true;
  }
  return false;
}
