"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Database,
  FileCode2,
  Filter,
  Layers,
  Search,
  Users,
} from "lucide-react";
import { PortalShell } from "@/components/ui/PortalShell";
import { PageHeader } from "@/components/ui/Primitives";
import { QuestionPreview } from "@/components/questions/QuestionPreview";
import {
  QuestionBankTable,
  type QuestionMetadataRow,
} from "@/components/questions/QuestionBankTable";
import type { RenderableQuestion } from "@/services/ingestion/types";

interface StatsResponse {
  totalQuestions: number;
  targetTotal: number;
  subjectDistribution: Record<string, number>;
  formatDistribution: Record<string, number>;
  difficultyDistribution: Array<{ label: string; count: number }>;
  topicDistribution: Array<{
    code: string;
    name: string;
    count: number;
    target: number;
    shortage: number;
  }>;
  setterDistribution: Array<{
    id: string;
    name: string;
    isSynthetic: boolean;
    count: number;
  }>;
  importBatches: Array<{
    id: string;
    sourceRepo: string;
    mode: string;
    totalScanned: number;
    acceptedCount: number;
    rejectedCount: number;
    duplicateCount: number;
    unsupportedCount: number;
    status: string;
    createdAt: string;
  }>;
}

export function QuestionBankDashboard() {
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [rows, setRows] = useState<QuestionMetadataRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [topicCode, setTopicCode] = useState("");
  const [format, setFormat] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [previewQuestion, setPreviewQuestion] =
    useState<RenderableQuestion | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    const res = await fetch("/api/v1/questions/stats");
    if (!res.ok) {
      throw new Error(`Failed to load stats (${res.status})`);
    }
    const data = (await res.json()) as StatsResponse;
    setStats(data);
  }, []);

  const loadQuestions = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "15",
    });
    if (topicCode) params.set("topicCode", topicCode);
    if (format) params.set("format", format);
    if (search.trim()) params.set("search", search.trim());

    const res = await fetch(`/api/v1/questions?${params.toString()}`);
    if (!res.ok) {
      throw new Error(`Failed to load questions (${res.status})`);
    }
    const data = (await res.json()) as {
      total: number;
      items: QuestionMetadataRow[];
    };
    setRows(data.items);
    setTotal(data.total);
  }, [page, topicCode, format, search]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        await Promise.all([loadStats(), loadQuestions()]);
        if (active) setError(null);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load data");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadStats, loadQuestions]);

  const handlePreview = async (questionId: string) => {
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await fetch(`/api/v1/questions/${questionId}/preview`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? `Preview denied (${res.status})`);
      }
      const data = (await res.json()) as RenderableQuestion;
      setPreviewQuestion(data);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Preview failed");
    } finally {
      setPreviewLoading(false);
    }
  };

  const shortage = stats ? Math.max(0, stats.targetTotal - stats.totalQuestions) : 0;

  return (
    <PortalShell
      roleLabel="ADMIN · QUESTION BANK"
      navItems={[
        { href: "/admin", label: "Overview" },
        { href: "/admin/question-bank", label: "Question Bank" },
        { href: "/portal", label: "Portal Switcher" },
      ]}
    >
      <div className="space-y-6">
        <PageHeader
          badge="Operational metadata"
          title="Encrypted question bank & ingestion telemetry"
          description="Question payloads and answer keys remain AES-256-GCM encrypted at rest with separate AAD isolation."
          actions={
            <div className="rounded-lg border border-[#27272A] bg-[#111113] px-4 py-2 text-right">
              <div className="text-[11px] font-mono text-[#71717A]">Available / Target</div>
              <div className="font-mono text-[16px] font-semibold text-[#FAFAFA] tabular-nums">
                {stats ? `${stats.totalQuestions.toLocaleString()} / ${stats.targetTotal.toLocaleString()}` : "—"}
              </div>
            </div>
          }
        />

        {error && (
          <div className="rounded-lg border border-[#EF4444]/40 bg-[#111113] px-4 py-3 text-sm text-[#FCA5A5]">
            {error}
          </div>
        )}

        {/* Capacity Shortage Notice */}
        {stats && shortage > 0 && (
          <div className="flex items-start gap-3 rounded-lg border border-[#F59E0B]/40 bg-[#111113] px-4 py-3 text-sm text-[#FCD34D]">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F59E0B]" />
            <div>
              <strong>Dataset Capacity Shortage Reported:</strong> Source
              repository provides {stats.totalQuestions} valid unique
              offline-ready questions (short by {shortage} vs. the 3,000
              demonstration target). No questions were duplicated to pad counts.
            </div>
          </div>
        )}

        {/* KPI Cards */}
        {stats && (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-[#111B2B] p-4">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Database className="h-4 w-4 text-blue-400" />
                Total Valid Questions
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold">
                {stats.totalQuestions.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Subjects:{" "}
                {Object.entries(stats.subjectDistribution)
                  .map(([k, v]) => `${k} (${v})`)
                  .join(", ") || "None"}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#111B2B] p-4">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Layers className="h-4 w-4 text-emerald-400" />
                Examination Topics
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold">
                {stats.topicDistribution.length}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                19 Biology chapters mapped to 10 topics
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#111B2B] p-4">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Users className="h-4 w-4 text-blue-400" />
                Synthetic Setters
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold">
                {stats.setterDistribution.length}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                Demo identities (not historical authors)
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#111B2B] p-4">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <FileCode2 className="h-4 w-4 text-amber-400" />
                Content Formats
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-xs font-mono">
                {Object.entries(stats.formatDistribution).map(([k, v]) => (
                  <span
                    key={k}
                    className="rounded bg-slate-800 px-2 py-1 text-slate-200"
                  >
                    {k}: {v}
                  </span>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Topic & Difficulty Distributions */}
        {stats && (
          <section className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-[#111B2B] p-5">
              <h2 className="text-sm font-semibold text-slate-100">
                Topic Distribution (Target: 300 / topic)
              </h2>
              <div className="mt-4 space-y-2.5">
                {stats.topicDistribution.map((t) => {
                  const pct = Math.min(100, Math.round((t.count / t.target) * 100));
                  return (
                    <div key={t.code} className="space-y-1 text-xs">
                      <div className="flex justify-between text-slate-300">
                        <span>
                          <span className="font-mono text-blue-300">{t.code}</span>{" "}
                          {t.name}
                        </span>
                        <span className="font-mono">
                          {t.count} / {t.target}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-blue-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-6">
              <div className="rounded-xl border border-slate-800 bg-[#111B2B] p-5">
                <h2 className="text-sm font-semibold text-slate-100">
                  Synthetic Difficulty Distribution (IRT b parameter)
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Provenance: SYNTHETIC_DEMO_IRT_V1 (not empirically calibrated)
                </p>
                <div className="mt-4 space-y-2">
                  {stats.difficultyDistribution.map((d) => (
                    <div
                      key={d.label}
                      className="flex items-center justify-between rounded bg-[#0D1524] px-3 py-2 text-xs"
                    >
                      <span className="text-slate-300">{d.label}</span>
                      <span className="font-mono font-semibold text-slate-100">
                        {d.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#111B2B] p-5">
                <h2 className="text-sm font-semibold text-slate-100">
                  Import Batch History
                </h2>
                <div className="mt-3 space-y-2 text-xs">
                  {stats.importBatches.length === 0 ? (
                    <p className="text-slate-400">No import batches recorded yet.</p>
                  ) : (
                    stats.importBatches.map((b) => (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#0D1524] px-3 py-2"
                      >
                        <div>
                          <span className="font-mono text-emerald-300">
                            {b.status}
                          </span>{" "}
                          <span className="text-slate-300">
                            ({b.acceptedCount} accepted, {b.duplicateCount} dup,{" "}
                            {b.rejectedCount} rejected)
                          </span>
                        </div>
                        <span className="font-mono text-slate-400">
                          {new Date(b.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Preview Panel */}
        {(previewLoading || previewError || previewQuestion) && (
          <QuestionPreview
            question={previewQuestion}
            loading={previewLoading}
            error={previewError}
            canViewAnswerKey={false}
            onClose={() => {
              setPreviewQuestion(null);
              setPreviewError(null);
            }}
          />
        )}

        {/* Filter Bar + Table */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-[#111B2B] p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
              <Filter className="h-4 w-4" />
              Filters
            </div>
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                placeholder="Search source ID or chapter..."
                className="w-full rounded-lg border border-slate-700 bg-[#090E17] py-1.5 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <select
              value={topicCode}
              onChange={(e) => {
                setPage(1);
                setTopicCode(e.target.value);
              }}
              aria-label="Filter by topic"
              className="rounded-lg border border-slate-700 bg-[#090E17] px-3 py-1.5 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="">All Topics</option>
              {stats?.topicDistribution.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.code} — {t.name}
                </option>
              ))}
            </select>

            <select
              value={format}
              onChange={(e) => {
                setPage(1);
                setFormat(e.target.value);
              }}
              aria-label="Filter by content format"
              className="rounded-lg border border-slate-700 bg-[#090E17] px-3 py-1.5 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="">All Formats</option>
              <option value="TEXT">TEXT</option>
              <option value="HTML">HTML</option>
              <option value="MATHML">MATHML</option>
              <option value="IMAGE">IMAGE</option>
            </select>
          </div>

          {loading && !stats ? (
            <div className="rounded-xl border border-slate-800 bg-[#111B2B] p-8 text-center text-sm text-slate-400">
              Loading encrypted question bank telemetry...
            </div>
          ) : (
            <QuestionBankTable
              rows={rows}
              total={total}
              page={page}
              pageSize={15}
              onPageChange={setPage}
              onPreview={handlePreview}
              canPreview={true}
            />
          )}
        </section>
      </div>
    </PortalShell>
  );
}
