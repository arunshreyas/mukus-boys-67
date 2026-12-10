import Link from "next/link";
import { ArrowRight, Database, Lock, Shield } from "lucide-react";

export default function HomePage() {
  return (
    <main className="min-h-screen bg-[#090E17] text-slate-100 flex items-center justify-center px-6">
      <div className="max-w-2xl w-full rounded-2xl border border-slate-800 bg-[#111B2B] p-8 shadow-xl space-y-6">
        <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-blue-400">
          <Shield className="h-4 w-4" aria-hidden="true" />
          GHOST PAPER • Examination Security Ecosystem
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-50">
          Resilient Question Bank &amp; Content Engine
        </h1>
        <p className="text-sm leading-relaxed text-slate-300">
          Normalised, sanitised, and AES-256-GCM encrypted question ingestion
          pipeline with strict answer-key isolation, 10-topic classification,
          synthetic setter &amp; IRT difficulty assignment, and offline-ready
          rendering.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 text-xs text-slate-300">
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1524] p-3">
            <Database className="h-4 w-4 text-blue-400 shrink-0" />
            <span>PostgreSQL JSONB encrypted envelopes</span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1524] p-3">
            <Lock className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>Strict role-based answer-key isolation</span>
          </div>
        </div>
        <div>
          <Link
            href="/admin/question-bank"
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
          >
            Open Question Bank Dashboard
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </main>
  );
}
