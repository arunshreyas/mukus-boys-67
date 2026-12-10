import { redirect } from "next/navigation";

export default async function ExaminationOverviewRedirect({
  searchParams,
}: {
  searchParams: Promise<{ examId?: string }>;
}) {
  const { examId } = await searchParams;
  redirect(examId ? `/trustee/exams/${encodeURIComponent(examId)}` : "/trustee/exams");
}
