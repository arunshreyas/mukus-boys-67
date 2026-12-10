import { RoleAuthGate } from "@/components/auth/RoleAuthGate";
import type { SidebarNavItem } from "@/components/ui/ManagementShell";

const SETTER_NAV: readonly SidebarNavItem[] = [
  { href: "/setter", label: "My Questions" },
  { href: "/setter/coverage", label: "Topic Coverage & Limits" },
];

export default function SetterLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleAuthGate
      requiredRole="SETTER"
      roleTitle="Paper Setter"
      deniedHint="You can only access your own authored questions with a SETTER identity."
      navItems={SETTER_NAV}
    >
      {children}
    </RoleAuthGate>
  );
}
