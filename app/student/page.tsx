import Link from "next/link";

export default function RetiredStudentPortalNotice() {
  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
        <div className="font-mono text-[11px] uppercase text-[#A1A1AA]">
          CENTRE-BASED DIGITAL EXAMINATION INFRASTRUCTURE
        </div>
        <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
          Public student portal retired
        </h1>
        <p className="text-[13px] leading-[20px] text-[#A1A1AA]">
          Secured does not support public student signup, self-enrolment, or remote home examinations.
          Candidates report in person to their assigned examination centre and verify identity at a registered workstation.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Link
            href="/terminal"
            className="inline-flex items-center rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B] hover:opacity-90"
          >
            Open candidate terminal (/terminal)
          </Link>
          <Link
            href="/terminal/results"
            className="inline-flex items-center rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-[13px] font-medium text-[#FAFAFA]"
          >
            Lookup published result
          </Link>
        </div>
      </div>
    </div>
  );
}
