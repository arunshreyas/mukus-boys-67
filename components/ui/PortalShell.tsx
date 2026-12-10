"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { Menu, X } from "lucide-react";

export interface PortalNavItem {
  href: string;
  label: string;
}

export function PortalShell({
  roleLabel,
  navItems,
  children,
}: {
  roleLabel: string;
  navItems: readonly PortalNavItem[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-[#09090B] text-[#FAFAFA] font-sans antialiased selection:bg-[#FAFAFA] selection:text-[#09090B] print:bg-white print:text-slate-900">
      {/* Floating Rounded Top Bar — matches landing page navigation */}
      <div className="sticky top-4 z-30 px-4 md:px-6 print:hidden">
        <header className="max-w-[1140px] mx-auto h-14 px-4 md:px-5 rounded-full border border-[#27272A]/90 bg-[#111113]/85 backdrop-blur-md shadow-lg shadow-black/40 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] rounded-full"
            >
              <div className="w-7 h-7 rounded-full bg-[#18181B] border border-[#27272A] flex items-center justify-center">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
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
            </Link>
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-[#18181B] border border-[#27272A] font-mono text-[11px] leading-[16px] text-[#A1A1AA]">
              {roleLabel}
            </span>
          </div>

          <nav
            aria-label="Portal navigation"
            className="hidden md:flex items-center gap-5"
          >
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`text-[13px] leading-[18px] font-medium transition-colors ${
                    active
                      ? "text-[#FAFAFA]"
                      : "text-[#A1A1AA] hover:text-[#FAFAFA]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Suspense>
              <Show when="signed-in">
                <UserButton />
              </Show>
              <Show when="signed-out">
                <SignInButton mode="modal">
                  <button
                    type="button"
                    className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-full bg-[#FAFAFA] text-[#09090B] text-[12px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Sign in
                  </button>
                </SignInButton>
              </Show>
            </Suspense>

            <button
              type="button"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((o) => !o)}
              className="md:hidden p-1.5 rounded-full border border-[#27272A] bg-[#18181B] text-[#FAFAFA]"
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {mobileOpen && (
          <nav
            aria-label="Mobile navigation"
            className="md:hidden max-w-[1140px] mx-auto mt-2 rounded-lg border border-[#27272A] bg-[#111113] p-3 flex flex-col gap-1"
          >
            <div className="px-2 py-1 font-mono text-[11px] text-[#71717A]">
              ROLE: {roleLabel}
            </div>
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`rounded-md px-3 py-2 text-[13px] font-medium ${
                    active
                      ? "bg-[#18181B] text-[#FAFAFA]"
                      : "text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#FAFAFA]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}
      </div>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 md:px-6 pt-10 pb-14 print:max-w-none print:p-0">
        {children}
      </main>

      <footer className="border-t border-[#27272A] bg-[#0C0C0E] print:hidden">
        <div className="max-w-[1200px] mx-auto px-4 md:px-6 py-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="text-[13px] font-semibold text-[#FAFAFA]">secured.</span>
            <span className="font-mono text-[11px] text-[#71717A]">{roleLabel} PORTAL</span>
          </div>
          <p className="text-[12px] text-[#71717A]">
            Zero-trust examination lifecycle &amp; offline resilience
          </p>
        </div>
      </footer>
    </div>
  );
}
