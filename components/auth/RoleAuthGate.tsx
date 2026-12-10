import React, { Suspense } from "react";
import Link from "next/link";
import { SignInButton, SignOutButton } from "@clerk/nextjs";
import type { UserRole } from "@/app/generated/prisma/client";
import { getCurrentUser } from "@/lib/auth/auth-service";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import {
  ManagementShell,
  type SidebarNavItem,
} from "@/components/ui/ManagementShell";
import { PortalShell } from "@/components/ui/PortalShell";

interface RoleAuthGateProps {
  requiredRole: UserRole;
  roleTitle: string;
  deniedHint: string;
  navItems: readonly SidebarNavItem[];
  shellMode?: "management" | "student";
  children: React.ReactNode;
}

async function GateInner({
  requiredRole,
  roleTitle,
  deniedHint,
  navItems,
  shellMode = "management",
  children,
}: RoleAuthGateProps) {
  const actor = await getCurrentUser().catch(() => null);

  if (!actor) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <div className="font-mono text-[11px] text-[#71717A]">
            PROTECTED PORTAL · 401
          </div>
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            {roleTitle} authentication required
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            Sign in with an authorised {requiredRole} account to access this workspace.
          </p>
          <div className="flex gap-2.5 pt-1">
            <SignInButton mode="modal" forceRedirectUrl="/portal">
              <button
                type="button"
                className="rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B] cursor-pointer"
              >
                Sign in
              </button>
            </SignInButton>
            <Link
              href="/"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-[13px] font-medium text-[#FAFAFA]"
            >
              Public home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (actor.status !== "ACTIVE" || actor.role !== requiredRole) {
    const targetPath = resolveRoleRedirectPath(actor.role);
    const statusIssue = actor.status !== "ACTIVE";
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <div className="font-mono text-[11px] text-[#FCA5A5]">
            {statusIssue
              ? `ACCOUNT ${actor.status} · 403`
              : `ACCESS DENIED · 403 (${actor.role})`}
          </div>
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            {statusIssue ? `Account status: ${actor.status}` : `${roleTitle} role required`}
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            {statusIssue
              ? "Your account must be ACTIVE before accessing protected examination workflows."
              : deniedHint}
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <Link
              href={targetPath}
              className="rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B]"
            >
              Open {actor.role} portal
            </Link>
            <SignOutButton redirectUrl="/">
              <button
                type="button"
                className="rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-[13px] font-medium text-[#FAFAFA] cursor-pointer hover:bg-[#1F1F23]"
              >
                Switch account
              </button>
            </SignOutButton>
            <Link
              href="/"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-[13px] font-medium text-[#FAFAFA]"
            >
              Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (shellMode === "student") {
    return (
      <PortalShell roleLabel="STUDENT" navItems={navItems}>
        {children}
      </PortalShell>
    );
  }

  return (
    <ManagementShell
      roleLabel={requiredRole as "ADMIN" | "SETTER" | "TRUSTEE" | "CENTRE_OPERATOR" | "INVESTIGATOR"}
      actorName={actor.name}
      actorEmail={actor.email}
      navItems={navItems}
    >
      {children}
    </ManagementShell>
  );
}

export function RoleAuthGate(props: RoleAuthGateProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090B] text-[#A1A1AA] flex items-center justify-center font-mono text-[12px]">
          Verifying {props.requiredRole} session...
        </div>
      }
    >
      <GateInner {...props} />
    </Suspense>
  );
}
