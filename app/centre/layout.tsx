import { RoleAuthGate } from "@/components/auth/RoleAuthGate";
import type { SidebarNavItem } from "@/components/ui/ManagementShell";

const CENTRE_NAV: readonly SidebarNavItem[] = [
  { href: "/centre", label: "Centre Hub & Attendance" },
  { href: "/centre/offline", label: "Offline Unlock & Print" },
  { href: "/centre/results", label: "Physical Results & Receipts" },
];

export default function CentreLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleAuthGate
      requiredRole="CENTRE_OPERATOR"
      roleTitle="Centre Operator"
      deniedHint="Access is restricted to provisioned CENTRE_OPERATOR accounts bound to an exam centre."
      navItems={CENTRE_NAV}
    >
      {children}
    </RoleAuthGate>
  );
}
