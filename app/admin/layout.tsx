import { Suspense } from "react";
import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { getCurrentUser } from "@/lib/auth/auth-service";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import {
  ManagementShell,
  type SidebarNavItem,
} from "@/components/ui/ManagementShell";

const ADMIN_NAV: readonly SidebarNavItem[] = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/exams", label: "Examinations" },
  { href: "/admin/generation", label: "Generation & Fairness" },
  { href: "/admin/release", label: "Distribution & Release" },
  { href: "/admin/results", label: "Results & Evaluation" },
  { href: "/admin/centres", label: "Exam Centres" },
  { href: "/admin/question-bank", label: "Question Bank" },
  { href: "/admin/users", label: "Users & Roles" },
  { href: "/admin/request-logs", label: "Request Logs" },
  { href: "/admin/audit-logs", label: "Audit Trail" },
  { href: "/admin/incidents", label: "Incidents" },
  { href: "/admin/settings", label: "Settings" },
];

async function AdminAuthGate({ children }: { children: React.ReactNode }) {
  const actor = await getCurrentUser().catch(() => null);

  if (!actor) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <div className="font-mono text-[11px] text-[#71717A]">PROTECTED PORTAL · 401</div>
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            Administrator authentication required
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            Sign in with an authorised ADMIN account to access examination control systems.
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

  if (actor.status !== "ACTIVE" || actor.role !== "ADMIN") {
    const targetPath = resolveRoleRedirectPath(actor.role);
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <div className="font-mono text-[11px] text-[#FCA5A5]">
            ACCESS DENIED · 403 ({actor.role})
          </div>
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            Administrator role required
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            Your account ({actor.email ?? actor.name}) is provisioned as{" "}
            <span className="font-mono text-[#FAFAFA]">{actor.role}</span> and cannot access the administrative portal.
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
      roleLabel="ADMIN"
      actorName={actor.name}
      actorEmail={actor.email}
      navItems={ADMIN_NAV}
    >
      {children}
    </ManagementShell>
  );
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090B] text-[#A1A1AA] flex items-center justify-center font-mono text-[12px]">
          Verifying ADMIN session...
        </div>
      }
    >
      <AdminAuthGate>{children}</AdminAuthGate>
    </Suspense>
  );
}
