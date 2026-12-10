import { redirect } from "next/navigation";

export default async function LegacyAdminExamDetailRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/trustee/exams/${id}`);
}
