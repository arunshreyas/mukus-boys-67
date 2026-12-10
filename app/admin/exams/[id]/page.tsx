import { Suspense } from "react";
import { redirect } from "next/navigation";

async function LegacyAdminExamDetailRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/trustee/exams/${id}`);
  return null;
}

export default function LegacyAdminExamDetailRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <LegacyAdminExamDetailRedirect params={params} />
    </Suspense>
  );
}
