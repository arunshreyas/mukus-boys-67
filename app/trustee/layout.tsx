import { Suspense } from "react";
import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { getCurrentUser } from "@/lib/auth/auth-service";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import {
  ManagementShell,
  type SidebarNavItem,
} from "@/components/ui/ManagementShell";

const TRUSTEE_NAV: readonly SidebarNavItem[] = [
  { href: "/trustee", label: "Approval Queue" },
  { href: "/trustee/commitments", label: "Commitments & Releases" },
  { href: "/trustee/security", label: "My Approvals & Security" },
];

async function TrusteeAuthGate({ children }: { children: React.ReactNode }) {
  const actor = await getCurrentUser().catch(() => null);

  if (!actor) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <div className="font-mono text-[11px] text-[#71717A]">PROTECTED PORTAL · 401</div>
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            Trustee authentication required
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            Sign in with a provisioned TRUSTEE Clerk account to inspect frozen commitments and submit your threshold release approval.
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

  if (actor.status !== "ACTIVE" || actor.role !== "TRUSTEE") {
    const targetPath = resolveRoleRedirectPath(actor.role);
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <div className="font-mono text-[11px] text-[#FCA5A5]">
            ACCESS DENIED · 403 ({actor.role})
          </div>
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            Trustee role required
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            Your account is provisioned as{" "}
            <span className="font-mono text-[#FAFAFA]">{actor.role}</span> and does not hold TRUSTEE Shamir key shares.
          </p>
          <div className="flex gap-2.5 pt-1">
            <Link
              href={targetPath}
              className="rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B]"
            >
              Open {actor.role} portal
            </Link>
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

  return (
    <ManagementShell
      roleLabel="TRUSTEE"
      actorName={actor.name}
      actorEmail={actor.email}
      navItems={TRUSTEE_NAV}
    >
      {children}
    </ManagementShell>
  );
}

export default function TrusteeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090B] text-[#A1A1AA] flex items-center justify-center font-mono text-[12px]">
          Verifying TRUSTEE session...
        </div>
      }
    >
      <TrusteeAuthGate>{children}</TrusteeAuthGate>
    </Suspense>
  );
}
