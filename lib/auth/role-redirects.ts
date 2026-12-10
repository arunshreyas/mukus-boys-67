import type { UserRole } from "@/app/generated/prisma/client";

const ROLE_REDIRECT_PATHS: Readonly<Record<UserRole, string>> = {
  ADMIN: "/portal", // Legacy retired role handled safely by PortalGate
  SETTER: "/setter",
  TRUSTEE: "/trustee",
  CENTRE_OPERATOR: "/centre",
  INVESTIGATOR: "/investigator",
  STUDENT: "/terminal", // Candidates verify at registered centre workstations without Clerk portals
};

/**
 * Resolves the authoritative server-side landing path for an active role.
 */
export function resolveRoleRedirectPath(role: UserRole): string {
  const path = ROLE_REDIRECT_PATHS[role];
  if (!path) {
    throw new Error(`Unsupported role for redirect: ${String(role)}`);
  }
  return path;
}
