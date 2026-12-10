"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ActionButton,
  ConfirmModal,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
} from "@/components/ui/Primitives";

interface ExamListItem {
  id: string;
  name: string;
  status: string;
}

interface ExamResultsPayload {
  exam: {
    id: string;
    name: string;
    status: string;
    deliveryMode: string;
    questionCount: number;
  };
  summary: {
    enrolledCount: number;
    submittedAttempts: number;
    totalResults: number;
    publishedCount: number;
    unpublishedCount: number;
    averageScore: number | null;
    highestScore: number | null;
    latestPublication: { version: number; status: string; publishedAt: string } | null;
  };
  results: Array<{
    id: string;
    score: number;
    maxScore: number;
    correctCount: number | null;
    incorrectCount: number | null;
    unansweredCount: number | null;
    evaluationSource: string;
    publicationStatus: string;
    evaluatedAt: string;
    publishedAt: string | null;
    student: {
      name: string;
      email: string | null;
      studentProfile: { registrationCode: string } | null;
    };
  }>;
  physicalBatches: Array<{
    id: string;
    rowCount: number;
    validCount: number;
    errorCount: number;
    status: string;
    uploadedAt: string;
    centre: { code: string; name: string };
  }>;
}

function TrusteeResultsContent() {
  const sp = useSearchParams();
  const initialId = sp.get("examId") ?? "";

  const [exams, setExams] = useState<ExamListItem[]>([]);
  const [selectedId, setSelectedId] = useState(initialId);
  const [data, setData] = useState<ExamResultsPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const loadExamResults = useCallback(async (id: string) => {
    if (!id) return;
    const res = await fetch(`/api/v1/exams/${id}/results`);
    if (res.ok) {
      setData(await res.json());
    }
  }, []);

  useEffect(() => {
    fetch("/api/v1/exams?page=1&pageSize=30")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = d?.items ?? [];
        setExams(list);
        setSelectedId((prev) => prev || list[0]?.id || "");
      });
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const t = setTimeout(() => void loadExamResults(selectedId), 0);
    return () => clearTimeout(t);
  }, [selectedId, loadExamResults]);

  async function handlePublish() {
    if (!selectedId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${selectedId}/results/publish`, {
        method: "POST",
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? "Publication failed" });
      } else {
        setFeedback({
          tone: "success",
          message: `Published ${d.publishedCount} evaluated results (publication v${d.publicationVersion}).`,
        });
        await loadExamResults(selectedId);
      }
    } finally {
      setBusy(false);
      setConfirmPublish(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Evaluation & Publication"
        title="Results management console"
        description="Inspect digital auto-evaluated attempts and verified centre physical CSV batches before explicitly publishing student results."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <Panel title="Select examination">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-md flex-1">
            <FieldLabel htmlFor="res-exam">Examination</FieldLabel>
            <SelectInput
              id="res-exam"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.status})
                </option>
              ))}
            </SelectInput>
          </div>
          {data && (
            <ActionButton
              variant="primary"
              disabled={busy || data.summary.unpublishedCount === 0}
              onClick={() => setConfirmPublish(true)}
            >
              {data.summary.unpublishedCount > 0
                ? `Publish ${data.summary.unpublishedCount} evaluated results`
                : "No pending unpublished results"}
            </ActionButton>
          )}
        </div>
      </Panel>

      {!data ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Submitted / Evaluated"
              value={`${data.summary.submittedAttempts} / ${data.summary.totalResults}`}
              hint={`${data.summary.enrolledCount} enrolled candidates`}
            />
            <MetricTile
              label="Published Results"
              value={data.summary.publishedCount}
              hint={`${data.summary.unpublishedCount} awaiting publication`}
            />
            <MetricTile
              label="Mean Score"
              value={data.summary.averageScore ?? "—"}
              hint={data.summary.highestScore !== null ? `Highest: ${data.summary.highestScore}` : "No scored results yet"}
            />
            <MetricTile
              label="Latest Publication"
              value={data.summary.latestPublication ? `v${data.summary.latestPublication.version}` : "NONE"}
              hint={data.summary.latestPublication?.publishedAt?.slice(0, 10) ?? "Unpublished"}
            />
          </div>

          <Panel title="Candidate evaluation ledger" subtitle="Sorted by score descending (up to 100 rows)">
            {data.results.length === 0 ? (
              <EmptyState
                title="No evaluated results yet"
                description="Results appear once digital attempts are submitted or physical centres upload CSV score batches."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-[#27272A] font-mono text-[11px] text-[#71717A]">
                      <th className="py-2 pr-3">Candidate</th>
                      <th className="py-2 pr-3">Reg Code</th>
                      <th className="py-2 pr-3">Source</th>
                      <th className="py-2 pr-3">Score</th>
                      <th className="py-2 pr-3">Breakdown</th>
                      <th className="py-2">Publication</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272A]/60">
                    {data.results.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-medium text-[#FAFAFA]">{r.student.name}</td>
                        <td className="py-2.5 pr-3 font-mono text-[#A1A1AA]">
                          {r.student.studentProfile?.registrationCode ?? "—"}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[#A1A1AA]">{r.evaluationSource}</td>
                        <td className="py-2.5 pr-3 font-mono text-[#FAFAFA]">
                          {r.score}/{r.maxScore}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[#71717A]">
                          {r.correctCount !== null
                            ? `+${r.correctCount} · -${r.incorrectCount} · ∅${r.unansweredCount}`
                            : "Physical aggregate"}
                        </td>
                        <td className="py-2.5">
                          <StatusPill
                            tone={r.publicationStatus === "PUBLISHED" ? "success" : "warning"}
                            label={r.publicationStatus}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel title="Physical centre CSV batches">
            {data.physicalBatches.length === 0 ? (
              <div className="text-[13px] text-[#A1A1AA]">No physical centre batches uploaded yet.</div>
            ) : (
              <div className="space-y-2">
                {data.physicalBatches.map((b) => (
                  <div
                    key={b.id}
                    className="rounded border border-[#27272A] bg-[#09090B] p-3 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                  >
                    <div>
                      <span className="font-mono text-[#FAFAFA]">{b.centre.code}</span>{" "}
                      <span className="text-[#A1A1AA]">({b.centre.name})</span>
                    </div>
                    <div className="font-mono text-[#A1A1AA]">
                      {b.validCount}/{b.rowCount} valid · {b.errorCount} errors · {b.status}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </>
      )}

      <ConfirmModal
        open={confirmPublish}
        title="Publish examination results?"
        description="Once published, students with evaluated attempts can inspect their scores and topic performance breakdown."
        confirmLabel="Publish results"
        busy={busy}
        onCancel={() => setConfirmPublish(false)}
        onConfirm={handlePublish}
      />
    </div>
  );
}

export default function TrusteeResultsPage() {
  return (
    <Suspense fallback={<div className="text-[12px] font-mono text-[#71717A]">Loading results console...</div>}>
      <TrusteeResultsContent />
    </Suspense>
  );
}
