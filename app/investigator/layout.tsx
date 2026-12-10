import { RoleAuthGate } from "@/components/auth/RoleAuthGate";
import type { SidebarNavItem } from "@/components/ui/ManagementShell";

const INVESTIGATOR_NAV: readonly SidebarNavItem[] = [
  { href: "/investigator", label: "Incident Queue" },
  { href: "/investigator/leaks", label: "Leak Attribution Engine" },
];

export default function InvestigatorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleAuthGate
      requiredRole="INVESTIGATOR"
      roleTitle="Forensic Investigator"
      deniedHint="Leak attribution and incident forensics require an active INVESTIGATOR account."
      navItems={INVESTIGATOR_NAV}
    >
      {children}
    </RoleAuthGate>
  );
}
