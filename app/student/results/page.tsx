"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ActionButton,
  DetailDrawer,
  EmptyState,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/ui/Primitives";

interface PublishedResultRow {
  id: string;
  examId: string;
  score: number;
  maxScore: number;
  percentage: number | null;
  correctCount: number | null;
  incorrectCount: number | null;
  unansweredCount: number | null;
  evaluationSource: string;
  publishedAt: string;
  exam: { id: string; name: string; startTime: string; deliveryMode: string };
  enrollment: { deliveryMode: string; centre: { code: string; name: string } | null } | null;
}

interface HistoryRow {
  id: string;
  deliveryMode: string;
  enrollmentStatus: string;
  admissionRef: string | null;
  exam: { id: string; name: string; startTime: string; status: string };
  attempt?: { attemptStatus: string; submittedAt: string | null } | null;
  result?: { id: string; score: number; maxScore: number; percentage: number | null } | null;
}

interface ResultDetail {
  id: string;
  score: number;
  maxScore: number;
  percentage: number | null;
  correctCount: number | null;
  incorrectCount: number | null;
  unansweredCount: number | null;
  evaluationSource: string;
  publishedAt: string;
  exam: { name: string; startTime: string; durationMinutes: number };
  topicPerformances: Array<{
    id: string;
    questionsAttempted: number;
    correctAnswers: number;
    incorrectAnswers: number;
    unansweredQuestions: number;
    score: number;
    maxScore: number;
    topic: { code: string; name: string };
  }>;
}

export default function StudentResultsHistoryPage() {
  const [results, setResults] = useState<PublishedResultRow[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [overview, setOverview] = useState<{
    completedExaminations: number;
    averagePercentage: number | null;
    highestPercentage: number | null;
  } | null>(null);
  const [detail, setDetail] = useState<ResultDetail | null>(null);
  const [loading, setLoading] = useState(true);

  const loadResults = useCallback(async () => {
    setLoading(true);
    try {
      const [rsRes, hsRes, ovRes] = await Promise.all([
        fetch("/api/v1/students/me/results"),
        fetch("/api/v1/students/me/exams?filter=history"),
        fetch("/api/v1/students/me/analytics/overview"),
      ]);
      if (rsRes.ok) {
        const d = await rsRes.json();
        setResults(d.results ?? []);
      }
      if (hsRes.ok) {
        const d = await hsRes.json();
        setHistory(d.enrollments ?? []);
      }
      if (ovRes.ok) {
        const d = await ovRes.json();
        setOverview(d.overview ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadResults(), 0);
    return () => clearTimeout(t);
  }, [loadResults]);

  async function openDetail(resultId: string) {
    const res = await fetch(`/api/v1/students/me/results/${resultId}`);
    if (res.ok) {
      const d = await res.json();
      setDetail(d.result ?? null);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Published evaluations only"
        title="Results & examination history"
        description="Inspect published scores, topic accuracy breakdowns, and historical participation records. Unpublished answer keys are strictly withheld."
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile label="Published Results" value={overview?.completedExaminations ?? results.length} />
        <MetricTile
          label="Average Score"
          value={overview?.averagePercentage !== null && overview?.averagePercentage !== undefined ? `${overview.averagePercentage}%` : "—"}
        />
        <MetricTile
          label="Highest Score"
          value={overview?.highestPercentage !== null && overview?.highestPercentage !== undefined ? `${overview.highestPercentage}%` : "—"}
        />
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <div className="space-y-6">
          <Panel title={`Published examination results (${results.length})`}>
            {results.length === 0 ? (
              <EmptyState
                title="No published results yet"
                description="Evaluated results appear here only after official administrator publication."
              />
            ) : (
              <div className="space-y-3">
                {results.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-lg border border-[#27272A] bg-[#09090B] p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-[14px] font-semibold text-[#FAFAFA]">{r.exam.name}</div>
                      <div className="font-mono text-[11px] text-[#71717A] mt-0.5">
                        Published {r.publishedAt.slice(0, 19).replace("T", " ")} UTC · {r.evaluationSource}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <StatusPill
                        tone="success"
                        label={`${r.score}/${r.maxScore}${r.percentage !== null ? ` (${r.percentage}%)` : ""}`}
                      />
                      <ActionButton variant="secondary" onClick={() => void openDetail(r.id)}>
                        Topic breakdown
                      </ActionButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title={`Examination history (${history.length})`}>
            {history.length === 0 ? (
              <EmptyState
                title="No historical attempts"
                description="Completed, attended, absent, and cancelled examinations appear here."
              />
            ) : (
              <div className="divide-y divide-[#27272A]">
                {history.map((h) => (
                  <div key={h.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <div>
                      <div className="font-medium text-[#FAFAFA]">{h.exam.name}</div>
                      <div className="font-mono text-[11px] text-[#71717A]">
                        {h.deliveryMode} · Ref {h.admissionRef ?? "—"} · {h.exam.startTime.slice(0, 10)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill label={h.enrollmentStatus} />
                      {h.result && (
                        <StatusPill tone="success" label={`${h.result.score}/${h.result.maxScore}`} />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      <DetailDrawer
        open={Boolean(detail)}
        title={detail?.exam.name ?? "Result breakdown"}
        subtitle={detail ? `Published ${detail.publishedAt.slice(0, 19).replace("T", " ")} UTC` : undefined}
        onClose={() => setDetail(null)}
      >
        {detail && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 font-mono text-[12px]">
              <MetricTile label="Score" value={`${detail.score}/${detail.maxScore}`} />
              <MetricTile
                label="Accuracy"
                value={
                  detail.correctCount !== null && detail.incorrectCount !== null
                    ? `${detail.correctCount}✓ / ${detail.incorrectCount}✗`
                    : "—"
                }
                hint={`${detail.unansweredCount ?? 0} unanswered`}
              />
            </div>
            <div>
              <div className="font-mono text-[11px] uppercase text-[#71717A] mb-2">
                Topic-level performance
              </div>
              {detail.topicPerformances.length === 0 ? (
                <p className="text-[12px] text-[#71717A]">
                  Per-topic breakdown is available for automated digital evaluations.
                </p>
              ) : (
                <div className="space-y-2">
                  {detail.topicPerformances.map((tp) => (
                    <div
                      key={tp.id}
                      className="rounded border border-[#27272A] bg-[#111113] p-3 flex items-center justify-between text-[12px]"
                    >
                      <div>
                        <div className="font-mono text-[11px] text-[#71717A]">{tp.topic.code}</div>
                        <div className="text-[#FAFAFA]">{tp.topic.name}</div>
                      </div>
                      <div className="font-mono text-[#FAFAFA]">
                        {tp.score}/{tp.maxScore}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
