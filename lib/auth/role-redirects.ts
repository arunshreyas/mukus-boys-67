import type { UserRole } from "@/app/generated/prisma/client";

const ROLE_REDIRECT_PATHS: Readonly<Record<UserRole, string>> = {
  ADMIN: "/admin",
  SETTER: "/setter",
  TRUSTEE: "/trustee",
  CENTRE_OPERATOR: "/centre",
  INVESTIGATOR: "/investigator",
  STUDENT: "/student",
};

/**
 * Resolves the authoritative server-side landing path for a provisioned role.
 */
export function resolveRoleRedirectPath(role: UserRole): string {
  const path = ROLE_REDIRECT_PATHS[role];
  if (!path) {
    throw new Error(`Unsupported role for redirect: ${String(role)}`);
  }
  return path;
}
