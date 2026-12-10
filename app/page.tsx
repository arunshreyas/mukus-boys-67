import { SignInButton, SignUpButton, Show, UserButton } from "@clerk/nextjs";
import {
  BarChart3,
  BookOpen,
  Fingerprint,
  GitBranch,
  Key,
  Lock,
  Network,
  Scale,
  ShieldCheck,
  Sigma,
} from "lucide-react";
import { Suspense } from "react";

const LIFECYCLE_STAGES = [
  {
    stage: "STAGE 01",
    title: "Paper generation",
    description: "90 questions per paper across 10 topics; max 6 per setter.",
    metric: "3,000 Q · 40 setters",
    metricSuccess: false,
    Icon: Sigma,
  },
  {
    stage: "STAGE 02",
    title: "Fairness lock",
    description: "Expected-score spread bounded across ability levels -1, 0, +1.",
    metric: "Spread <= 0.5 marks",
    metricSuccess: false,
    Icon: BarChart3,
  },
  {
    stage: "STAGE 03",
    title: "Encrypted staging",
    description: "Pre-staged ciphertexts with zero plaintext prior to release.",
    metric: "400 online · 100 offline",
    metricSuccess: false,
    Icon: Lock,
  },
  {
    stage: "STAGE 04",
    title: "Trustee disclosure",
    description: "Threshold quorum unlocks timed online and offline keys.",
    metric: "3-of-5 quorum · <= 200 B",
    metricSuccess: true,
    Icon: Key,
  },
  {
    stage: "STAGE 05",
    title: "Leak attribution",
    description: "Per-centre cryptographic fingerprints isolate disclosure source.",
    metric: "500 unique traces",
    metricSuccess: false,
    Icon: Fingerprint,
  },
] as const;

const CAPABILITIES = [
  {
    title: "Secure paper generation",
    description:
      "Assembles 500 unique 90-question papers from a 3,000-question bank across 10 topics—enforcing exactly 9 questions per topic and at most 6 questions from any single setter.",
    leftMeta: "40 setters · 75 Q/setter",
    rightMeta: "9 Q/topic",
    rightSuccess: false,
    Icon: BookOpen,
  },
  {
    title: "Mathematical fairness",
    description:
      "Psychometric calibration ensures every generated paper delivers equivalent difficulty, constraining expected-score spread to at most 0.5 marks at ability levels -1, 0, and +1.",
    leftMeta: "Ability theta: -1, 0, +1",
    rightMeta: "Spread <= 0.5",
    rightSuccess: false,
    Icon: Scale,
  },
  {
    title: "Encrypted distribution",
    description:
      "Distributes centre-specific encrypted bundles ahead of the examination window. Supports 400 online centres and 100 offline centres via compact <= 200-byte release payloads.",
    leftMeta: "500 centres staged",
    rightMeta: "Payload <= 200 B",
    rightSuccess: false,
    Icon: Network,
  },
  {
    title: "Trustee-controlled disclosure",
    description:
      "No single administrator can decrypt a paper early. Five independent release trustees govern decryption, requiring at least 3 cryptographic approvals to open a release gate.",
    leftMeta: "5 independent trustees",
    rightMeta: "Min 3 approvals",
    rightSuccess: true,
    Icon: ShieldCheck,
  },
] as const;

const PORTALS = [
  {
    title: "Administrator",
    path: "/admin",
    description:
      "Cycle orchestration, centre provisioning, setter quotas, and paper generation runs.",
  },
  {
    title: "Question setter",
    path: "/setter",
    description:
      "Isolated item authoring and psychometric difficulty tagging without batch visibility.",
  },
  {
    title: "Release trustee",
    path: "/trustee",
    description:
      "Independent 3-of-5 threshold signature approvals for timed paper disclosure.",
  },
  {
    title: "Centre operator",
    path: "/centre",
    description:
      "Encrypted bundle staging, online sync, and <= 200-byte offline key retrieval.",
  },
  {
    title: "Security investigator",
    path: "/investigator",
    description:
      "Forensic watermark extraction, leak attribution, and immutable audit inspection.",
  },
  {
    title: "Student",
    path: "/student",
    description:
      "Public registration, examination verification, and distraction-free test delivery.",
  },
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#09090B] text-[#FAFAFA] font-sans antialiased selection:bg-[#FAFAFA] selection:text-[#09090B]">
      {/* Top Site Navigation */}
      <header className="border-b border-[#27272A] bg-[#09090B] sticky top-0 z-20">
        <div className="max-w-[1200px] mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] rounded"
          >
            <div className="w-6 h-6 rounded bg-[#18181B] border border-[#27272A] flex items-center justify-center">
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
              href="#security"
              className="text-[13px] leading-[18px] font-medium text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              Security
            </a>
            <a
              href="#how-it-works"
              className="text-[13px] leading-[18px] font-medium text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              How it works
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Suspense>
              <Show when="signed-out">
                <SignUpButton mode="modal">
                  <button
                    type="button"
                    className="hidden sm:inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md bg-[#18181B] text-[#FAFAFA] border border-[#27272A] text-[13px] leading-[18px] font-medium hover:bg-[#111113] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] transition-colors cursor-pointer"
                  >
                    Student registration
                  </button>
                </SignUpButton>
                <SignInButton mode="modal">
                  <button
                    type="button"
                    className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md bg-[#FAFAFA] text-[#09090B] text-[13px] leading-[18px] font-medium hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] transition-opacity cursor-pointer"
                  >
                    Sign in
                  </button>
                </SignInButton>
              </Show>
              <Show when="signed-in">
                <UserButton />
              </Show>
            </Suspense>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="max-w-[1200px] mx-auto px-4 md:px-6 pt-8 pb-8 flex flex-col gap-8">
          <div className="flex flex-col items-start gap-4 max-w-3xl">
            <span
              role="status"
              className="inline-flex items-center gap-2 px-2 py-1 rounded bg-[#18181B] text-[#A1A1AA] border border-[#27272A] font-mono text-[12px] leading-[16px]"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" aria-hidden="true" />
              <span>Cryptographic examination infrastructure</span>
            </span>

            <h1 className="text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-[-0.75px] text-[#FAFAFA] text-balance">
              Examination integrity, engineered.
            </h1>

            <p className="text-[14px] leading-[20px] text-[#A1A1AA] max-w-prose text-pretty">
              Secure examination generation, controlled disclosure and verifiable integrity — even when connectivity fails.
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Suspense>
                <Show when="signed-out">
                  <SignInButton mode="modal">
                    <button
                      type="button"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-[#FAFAFA] text-[#09090B] text-[13px] leading-[18px] font-medium hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] transition-opacity cursor-pointer"
                    >
                      Sign in
                    </button>
                  </SignInButton>
                  <SignUpButton mode="modal">
                    <button
                      type="button"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-[#18181B] text-[#FAFAFA] border border-[#27272A] text-[13px] leading-[18px] font-medium hover:bg-[#111113] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] transition-colors cursor-pointer"
                    >
                      Register as a student
                    </button>
                  </SignUpButton>
                </Show>
              </Suspense>
            </div>
          </div>

          {/* Minimal Examination Lifecycle Visualisation */}
          <article
            aria-label="Examination security lifecycle"
            className="bg-[#111113] border border-[#27272A] rounded-lg p-4 md:p-6 flex flex-col gap-4"
          >
            <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#27272A]">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[#A1A1AA]" aria-hidden="true" />
                <h2 className="text-[14px] leading-[20px] font-semibold tracking-[-0.1px] text-[#FAFAFA]">
                  Examination lifecycle pipeline
                </h2>
              </div>
              <span className="font-mono text-[12px] leading-[16px] text-[#A1A1AA]">
                Demonstration cycle · 500 centres · 500 papers
              </span>
            </header>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-stretch">
              {LIFECYCLE_STAGES.map(({ stage, title, description, metric, metricSuccess, Icon }) => (
                <div
                  key={stage}
                  className="flex flex-col justify-between gap-3 p-3 rounded-md bg-[#09090B] border border-[#27272A]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[12px] leading-[16px] text-[#A1A1AA]">
                      {stage}
                    </span>
                    <Icon className="w-4 h-4 text-[#A1A1AA]" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-[14px] leading-[20px] font-semibold tracking-[-0.1px] text-[#FAFAFA]">
                      {title}
                    </h3>
                    <p className="text-[13px] leading-[18px] text-[#A1A1AA]">{description}</p>
                  </div>
                  <span
                    className={`font-mono text-[12px] leading-[16px] pt-1.5 border-t border-[#27272A] tabular-nums ${
                      metricSuccess ? "text-[#22C55E]" : "text-[#FAFAFA]"
                    }`}
                  >
                    {metric}
                  </span>
                </div>
              ))}
            </div>
          </article>
        </section>

        {/* Demonstration Scale Strip */}
        <section
          aria-label="Platform demonstration scale"
          className="border-y border-[#27272A] bg-[#0C0C0E]"
        >
          <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="flex flex-col gap-1">
              <span className="text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-[-0.75px] text-[#FAFAFA] tabular-nums">
                500
              </span>
              <span className="text-[13px] leading-[18px] text-[#A1A1AA]">
                Examination centres (400 online, 100 offline)
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-[-0.75px] text-[#FAFAFA] tabular-nums">
                3,000
              </span>
              <span className="text-[13px] leading-[18px] text-[#A1A1AA]">
                Curated questions across 10 topics
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-[-0.75px] text-[#FAFAFA] tabular-nums">
                0.5
              </span>
              <span className="text-[13px] leading-[18px] text-[#A1A1AA]">
                Max expected-score spread (marks)
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-[-0.75px] text-[#FAFAFA] tabular-nums">
                200 B
              </span>
              <span className="text-[13px] leading-[18px] text-[#A1A1AA]">
                Maximum offline release payload
              </span>
            </div>
          </div>
        </section>

        {/* Core Capabilities */}
        <section
          id="platform"
          className="max-w-[1200px] mx-auto px-4 md:px-6 py-8 flex flex-col gap-6"
        >
          <div id="security" className="flex flex-col gap-1 max-w-2xl">
            <h2 className="text-[22px] leading-[28px] font-semibold tracking-[-0.4px] text-[#FAFAFA]">
              Engineered for zero premature disclosure
            </h2>
            <p className="text-[14px] leading-[20px] text-[#A1A1AA]">
              Every stage of the examination lifecycle is isolated by role, bounded mathematically, and attested cryptographically.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
            {CAPABILITIES.map(({ title, description, leftMeta, rightMeta, rightSuccess, Icon }) => (
              <article
                key={title}
                className="flex flex-col justify-between gap-4 p-4 rounded-lg bg-[#111113] text-[#FAFAFA] border border-[#27272A] h-full"
              >
                <header className="flex items-center justify-between gap-2">
                  <h3 className="text-[16px] leading-[22px] font-semibold tracking-[-0.2px] text-[#FAFAFA]">
                    {title}
                  </h3>
                  <Icon className="w-[18px] h-[18px] text-[#A1A1AA]" aria-hidden="true" />
                </header>
                <p className="text-[13px] leading-[18px] text-[#A1A1AA]">{description}</p>
                <div className="pt-3 border-t border-[#27272A] flex items-center justify-between">
                  <span className="font-mono text-[12px] leading-[16px] text-[#A1A1AA]">
                    {leftMeta}
                  </span>
                  <span
                    className={`font-mono text-[12px] leading-[16px] ${
                      rightSuccess ? "text-[#22C55E]" : "text-[#FAFAFA]"
                    }`}
                  >
                    {rightMeta}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Six Role-Isolated Portals */}
        <section
          id="how-it-works"
          className="max-w-[1200px] mx-auto px-4 md:px-6 pb-8 flex flex-col gap-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[#27272A] pt-8">
            <div className="flex flex-col gap-1 max-w-2xl">
              <h2 className="text-[22px] leading-[28px] font-semibold tracking-[-0.4px] text-[#FAFAFA]">
                Six role-isolated portals
              </h2>
              <p className="text-[14px] leading-[20px] text-[#A1A1AA]">
                Powered by Clerk authentication. Operational roles require authorised invitations; public registration is reserved for students.
              </p>
            </div>
            <span className="font-mono text-[12px] leading-[16px] text-[#A1A1AA]">
              Strict RBAC · No role switching
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
            {PORTALS.map(({ title, path, description }) => (
              <div
                key={path}
                className="p-4 rounded-lg bg-[#111113] border border-[#27272A] flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[14px] leading-[20px] font-semibold tracking-[-0.1px] text-[#FAFAFA]">
                    {title}
                  </span>
                  <span className="font-mono text-[12px] leading-[16px] text-[#A1A1AA]">
                    {path}
                  </span>
                </div>
                <p className="text-[13px] leading-[18px] text-[#A1A1AA]">{description}</p>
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
          <p className="font-mono text-[12px] leading-[16px] text-[#A1A1AA]">
            Demonstration environment. Illustrative metrics and security workflows are not independently verified.
          </p>
        </div>
      </footer>
    </div>
  );
}
