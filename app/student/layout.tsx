import { RoleAuthGate } from "@/components/auth/RoleAuthGate";
import type { SidebarNavItem } from "@/components/ui/ManagementShell";

const STUDENT_NAV: readonly SidebarNavItem[] = [
  { href: "/student", label: "Dashboard" },
  { href: "/student/exams", label: "Examinations" },
  { href: "/student/exam", label: "Exam Room" },
  { href: "/student/results", label: "Results & History" },
  { href: "/student/profile", label: "Profile" },
];

export default function StudentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleAuthGate
      requiredRole="STUDENT"
      roleTitle="Candidate"
      deniedHint="Student examination workspace is reserved for active STUDENT accounts."
      navItems={STUDENT_NAV}
      shellMode="student"
    >
      {children}
    </RoleAuthGate>
  );
}
