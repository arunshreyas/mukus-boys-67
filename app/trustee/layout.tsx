import { RoleAuthGate } from "@/components/auth/RoleAuthGate";
import type { SidebarNavItem } from "@/components/ui/ManagementShell";

const TRUSTEE_NAV: readonly SidebarNavItem[] = [
  { href: "/trustee", label: "Dashboard", section: "Overview" },
  { href: "/trustee/exams", label: "Examinations", section: "Examination Management" },
  { href: "/trustee/question-bank", label: "Question Bank", section: "Examination Management" },
  { href: "/trustee/generation", label: "Generation & Fairness", section: "Examination Management" },
  { href: "/trustee/centres", label: "Exam Centres", section: "Examination Management" },
  { href: "/trustee/release", label: "Distribution & Release", section: "Examination Management" },
  { href: "/trustee/results", label: "Results & Evaluation", section: "Examination Management" },
  { href: "/trustee/approvals", label: "Approvals & History", section: "Governance" },
  { href: "/trustee/commitments", label: "Commitments", section: "Governance" },
  { href: "/trustee/request-logs", label: "Request Logs", section: "Security & Monitoring" },
  { href: "/trustee/audit-logs", label: "Audit Trail", section: "Security & Monitoring" },
  { href: "/trustee/incidents", label: "Security Incidents", section: "Security & Monitoring" },
  { href: "/trustee/users", label: "User Provisioning", section: "Administration" },
  { href: "/trustee/settings", label: "Policy & Settings", section: "Administration" },
];

export default function TrusteeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleAuthGate
      requiredRole="TRUSTEE"
      roleTitle="Examination Trustee"
      deniedHint="This examination governance portal is reserved for the five independent voting TRUSTEE identities."
      navItems={TRUSTEE_NAV}
    >
      {children}
    </RoleAuthGate>
  );
}
