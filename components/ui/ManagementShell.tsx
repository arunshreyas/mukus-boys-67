"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { Menu, X } from "lucide-react";

export interface SidebarNavItem {
  href: string;
  label: string;
  section?: string;
}

export function ManagementShell({
  roleLabel,
  actorName,
  actorEmail,
  navItems,
  children,
}: {
  roleLabel: "SETTER" | "TRUSTEE" | "CENTRE_OPERATOR" | "INVESTIGATOR";
  actorName?: string;
  actorEmail?: string | null;
  navItems: readonly SidebarNavItem[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const rootHref = navItems[0]?.href ?? "/";

  const navContent = (
    <div className="flex flex-col h-full justify-between gap-6">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-2 px-2">
          <Link
            href="/"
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
            <span className="text-[16px] font-semibold tracking-[-0.2px] text-[#FAFAFA]">
              secured.
            </span>
          </Link>
          <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#18181B] border border-[#27272A] font-mono text-[10px] text-[#A1A1AA]">
            {roleLabel}
          </span>
        </div>

        <nav aria-label={`${roleLabel} sidebar`} className="space-y-1">
          {navItems.map((item, idx) => {
            const prevSection = idx > 0 ? navItems[idx - 1]?.section : undefined;
            const showSection = Boolean(item.section && item.section !== prevSection);
            const active =
              pathname === item.href ||
              (item.href !== rootHref && pathname.startsWith(`${item.href}/`));
            return (
              <React.Fragment key={item.href}>
                {showSection && (
                  <div
                    className={`px-3 pb-1 font-mono text-[10px] uppercase tracking-[0.06em] text-[#71717A] ${
                      idx === 0 ? "pt-0" : "pt-3"
                    }`}
                  >
                    {item.section}
                  </div>
                )}
                <Link
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center justify-between rounded-md px-3 py-2 text-[13px] leading-[18px] font-medium transition-colors ${
                    active
                      ? "bg-[#18181B] text-[#FAFAFA] border border-[#27272A]"
                      : "text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-[#18181B]/60 border border-transparent"
                  }`}
                >
                  <span>{item.label}</span>
                </Link>
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[#27272A] pt-4 px-2 space-y-3">
        {actorName && (
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[#FAFAFA] truncate">
              {actorName}
            </div>
            {actorEmail && (
              <div className="font-mono text-[11px] text-[#71717A] truncate">
                {actorEmail}
              </div>
            )}
          </div>
        )}
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="text-[12px] text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
          >
            Public home
          </Link>
          <Suspense>
            <Show when="signed-in">
              <UserButton />
            </Show>
            <Show when="signed-out">
              <SignInButton mode="modal" forceRedirectUrl="/portal">
                <button
                  type="button"
                  className="rounded-full bg-[#FAFAFA] px-3 py-1 text-[11px] font-medium text-[#09090B]"
                >
                  Sign in
                </button>
              </SignInButton>
            </Show>
          </Suspense>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#09090B] text-[#FAFAFA] font-sans antialiased selection:bg-[#FAFAFA] selection:text-[#09090B]">
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-[#27272A] bg-[#0C0C0E] p-4 sticky top-0 h-screen">
        {navContent}
      </aside>

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile / tablet floating header */}
        <div className="lg:hidden sticky top-3 z-30 px-4 pt-3">
          <header className="h-12 px-4 rounded-full border border-[#27272A] bg-[#111113]/90 backdrop-blur-md flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold tracking-[-0.2px]">secured.</span>
              <span className="px-2 py-0.5 rounded bg-[#18181B] border border-[#27272A] font-mono text-[10px] text-[#A1A1AA]">
                {roleLabel}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Suspense>
                <Show when="signed-in">
                  <UserButton />
                </Show>
              </Suspense>
              <button
                type="button"
                aria-label="Toggle sidebar menu"
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((v) => !v)}
                className="p-1.5 rounded-full border border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
              >
                {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </header>

          {mobileOpen && (
            <div className="mt-2 rounded-lg border border-[#27272A] bg-[#111113] p-4">
              {navContent}
            </div>
          )}
        </div>

        <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 md:px-8 py-8 md:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
