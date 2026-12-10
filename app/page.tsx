import { SignInButton, SignUpButton, Show, UserButton } from "@clerk/nextjs";
import {
  Building2,
  CheckCircle2,
  FileCheck2,
  GraduationCap,
  Lock,
  Scale,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import { Suspense } from "react";
import Link from "next/link";

const PILLARS = [
  {
    title: "Controlled access",
    description: "Strict role isolation ensures no single party can view or release assessments prematurely.",
    Icon: Lock,
  },
  {
    title: "Offline resilience",
    description: "Reliable delivery engineered for examination centres operating in low-connectivity regions.",
    Icon: WifiOff,
  },
  {
    title: "Verifiable compliance",
    description: "Tamper-evident operational logging provides complete accountability across every cycle.",
    Icon: FileCheck2,
  },
] as const;

const CAPABILITIES = [
  {
    title: "Fairness at scale",
    description:
      "Automated assessment assembly maintains consistent difficulty and balanced subject coverage across every examination venue.",
    tag: "Psychometric balance",
    Icon: Scale,
  },
  {
    title: "Protected until exam time",
    description:
      "Assessments remain sealed ahead of the scheduled window, requiring multi-party authorisation before centres can unlock.",
    tag: "Zero premature access",
    Icon: ShieldCheck,
  },
  {
    title: "Built for real-world centres",
    description:
      "Pre-staged delivery and lightweight release verification keep examinations running smoothly even when networks drop.",
    tag: "Online & offline ready",
    Icon: WifiOff,
  },
  {
    title: "Institutional accountability",
    description:
      "Structured audit trails and incident review workflows help examination boards protect trust and investigate anomalies.",
    tag: "Full traceability",
    Icon: CheckCircle2,
  },
] as const;

const AUDIENCES = [
  {
    title: "Examination boards",
    description:
      "Orchestrate large-scale assessment cycles with enforced fairness, governance approvals, and operational oversight.",
    Icon: ShieldCheck,
  },
  {
    title: "Test centres",
    description:
      "Receive verified examination packages ahead of schedule and unlock on time with confidence, online or offline.",
    Icon: Building2,
  },
  {
    title: "Candidates",
    description:
      "Simple registration, verified enrolment, and a calm, distraction-free assessment experience.",
    Icon: GraduationCap,
  },
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#09090B] text-[#FAFAFA] font-sans antialiased selection:bg-[#FAFAFA] selection:text-[#09090B]">
      {/* Floating Rounded Top Navigation */}
      <div className="sticky top-4 z-30 px-4 md:px-6">
        <header className="max-w-[1140px] mx-auto h-14 px-4 md:px-5 rounded-full border border-[#27272A]/90 bg-[#111113]/85 backdrop-blur-md shadow-lg shadow-black/40 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] rounded-full"
          >
            <div className="w-7 h-7 rounded-full bg-[#18181B] border border-[#27272A] flex items-center justify-center">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 1.5L13.5 3.75V7.5C13.5 11.05 11.15 14.2 8 15C4.85 14.2 2.5 11.05 2.5 7.5V3.75L8 1.5Z"
                  stroke="#FAFAFA"
                  strokeWidth="1.25"
                  strokeLinejoin="round"
                />
                <rect
                  x="6.5"
                  y="6.5"
                  width="3"
                  height="3.5"
                  rx="0.75"
                  stroke="#FAFAFA"
                  strokeWidth="1.2"
                />
              </svg>
            </div>
            <span className="text-[16px] leading-[22px] font-semibold tracking-[-0.2px] text-[#FAFAFA]">
              secured.
            </span>
          </a>

          <nav aria-label="Primary site navigation" className="hidden md:flex items-center gap-6">
            <a
              href="#platform"
              className="text-[13px] leading-[18px] font-medium text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              Platform
            </a>
            <a
              href="#capabilities"
              className="text-[13px] leading-[18px] font-medium text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              Capabilities
            </a>
            <a
              href="#who-its-for"
              className="text-[13px] leading-[18px] font-medium text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              Who it&apos;s for
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Suspense>
              <Show when="signed-out">
                <SignUpButton mode="modal" forceRedirectUrl="/portal">
                  <button
                    type="button"
                    className="hidden sm:inline-flex items-center justify-center gap-2 px-3.5 py-1.5 rounded-full bg-[#18181B] text-[#FAFAFA] border border-[#27272A] text-[13px] leading-[18px] font-medium hover:bg-[#1F1F23] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] transition-colors cursor-pointer"
                  >
                    Student registration
                  </button>
                </SignUpButton>
                <SignInButton mode="modal" forceRedirectUrl="/portal">
                  <button
                    type="button"
                    className="inline-flex items-center justify-center gap-2 px-4 py-1.5 rounded-full bg-[#FAFAFA] text-[#09090B] text-[13px] leading-[18px] font-medium hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] transition-opacity cursor-pointer"
                  >
                    Sign in
                  </button>
                </SignInButton>
              </Show>
              <Show when="signed-in">
                <Link
                  href="/portal"
                  className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-full bg-[#FAFAFA] text-[#09090B] text-[12px] leading-[16px] font-medium hover:opacity-90 transition-opacity"
                >
                  Open portal
                </Link>
                <UserButton />
              </Show>
            </Suspense>
          </div>
        </header>
      </div>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="max-w-[1200px] mx-auto px-4 md:px-6 pt-12 pb-12 flex flex-col gap-10">
          <div className="flex flex-col items-start gap-4 max-w-2xl">
            <span
              role="status"
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#18181B] text-[#A1A1AA] border border-[#27272A] font-mono text-[12px] leading-[16px]"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" aria-hidden="true" />
              <span>Trusted assessment infrastructure</span>
            </span>

            <h1 className="text-[32px] leading-[38px] md:text-[42px] md:leading-[48px] font-semibold tracking-[-0.8px] text-[#FAFAFA] text-balance">
              Examination integrity, engineered.
            </h1>

            <p className="text-[15px] leading-[22px] text-[#A1A1AA] max-w-prose text-pretty">
              End-to-end assessment delivery built for high-stakes institutions — protecting every paper from authoring to grading, even when connectivity fails.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Suspense>
                <Show when="signed-out">
                  <SignInButton mode="modal" forceRedirectUrl="/portal">
                    <button
                      type="button"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#FAFAFA] text-[#09090B] text-[13px] leading-[18px] font-medium hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] transition-opacity cursor-pointer"
                    >
                      Sign in
                    </button>
                  </SignInButton>
                  <SignUpButton mode="modal" forceRedirectUrl="/portal">
                    <button
                      type="button"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#18181B] text-[#FAFAFA] border border-[#27272A] text-[13px] leading-[18px] font-medium hover:bg-[#111113] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] transition-colors cursor-pointer"
                    >
                      Register as a student
                    </button>
                  </SignUpButton>
                </Show>
                <Show when="signed-in">
                  <Link
                    href="/portal"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#FAFAFA] text-[#09090B] text-[13px] leading-[18px] font-medium hover:opacity-90 transition-opacity"
                  >
                    Go to authorised portal
                  </Link>
                </Show>
              </Suspense>
            </div>
          </div>

          {/* Three Core Pillars */}
          <div id="platform" className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {PILLARS.map(({ title, description, Icon }) => (
              <div
                key={title}
                className="p-5 rounded-lg bg-[#111113] border border-[#27272A] flex flex-col gap-3"
              >
                <div className="w-8 h-8 rounded-md bg-[#18181B] border border-[#27272A] flex items-center justify-center">
                  <Icon className="w-4 h-4 text-[#FAFAFA]" aria-hidden="true" />
                </div>
                <h2 className="text-[15px] leading-[22px] font-semibold text-[#FAFAFA]">{title}</h2>
                <p className="text-[13px] leading-[19px] text-[#A1A1AA]">{description}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Capabilities */}
        <section
          id="capabilities"
          className="border-t border-[#27272A] bg-[#0C0C0E]"
        >
          <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-12 flex flex-col gap-8">
            <div className="flex flex-col gap-1.5 max-w-2xl">
              <h2 className="text-[22px] leading-[28px] font-semibold tracking-[-0.4px] text-[#FAFAFA]">
                Built for high-stakes assessments
              </h2>
              <p className="text-[14px] leading-[20px] text-[#A1A1AA]">
                Designed to eliminate premature leaks, guarantee fair evaluation, and keep examination centres running reliably.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              {CAPABILITIES.map(({ title, description, tag, Icon }) => (
                <article
                  key={title}
                  className="flex flex-col justify-between gap-4 p-5 rounded-lg bg-[#111113] text-[#FAFAFA] border border-[#27272A] h-full"
                >
                  <header className="flex items-center justify-between gap-2">
                    <h3 className="text-[16px] leading-[22px] font-semibold tracking-[-0.2px] text-[#FAFAFA]">
                      {title}
                    </h3>
                    <Icon className="w-[18px] h-[18px] text-[#A1A1AA]" aria-hidden="true" />
                  </header>
                  <p className="text-[13px] leading-[19px] text-[#A1A1AA]">{description}</p>
                  <div className="pt-3 border-t border-[#27272A]">
                    <span className="font-mono text-[12px] leading-[16px] text-[#A1A1AA]">
                      {tag}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Who It's For */}
        <section
          id="who-its-for"
          className="max-w-[1200px] mx-auto px-4 md:px-6 py-12 flex flex-col gap-8"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1.5 max-w-2xl">
              <h2 className="text-[22px] leading-[28px] font-semibold tracking-[-0.4px] text-[#FAFAFA]">
                One platform for every stakeholder
              </h2>
              <p className="text-[14px] leading-[20px] text-[#A1A1AA]">
                Institutional staff sign in via authorised invitations; students can register directly to access their assigned examinations.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {AUDIENCES.map(({ title, description, Icon }) => (
              <div
                key={title}
                className="p-5 rounded-lg bg-[#111113] border border-[#27272A] flex flex-col gap-3"
              >
                <div className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 text-[#FAFAFA]" aria-hidden="true" />
                  <h3 className="text-[15px] leading-[20px] font-semibold text-[#FAFAFA]">
                    {title}
                  </h3>
                </div>
                <p className="text-[13px] leading-[19px] text-[#A1A1AA]">{description}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#27272A] bg-[#0C0C0E]">
        <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-[14px] leading-[20px] font-semibold tracking-[-0.1px] text-[#FAFAFA]">
              secured.
            </span>
            <span className="text-[13px] leading-[18px] text-[#A1A1AA]">
              Examination integrity, engineered.
            </span>
          </div>
          <p className="text-[12px] leading-[16px] text-[#71717A]">
            © 2026 secured. Built for high-stakes academic and institutional assessments.
          </p>
        </div>
      </footer>
    </div>
  );
}
