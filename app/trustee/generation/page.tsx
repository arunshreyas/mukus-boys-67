"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  MetricTile,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
} from "@/components/ui/Primitives";

interface FairnessRow {
  abilityLevel: number;
  minimumExpectedScore: number;
  maximumExpectedScore: number;
  meanExpectedScore: number;
  standardDeviation?: number;
  scoreSpread: number;
  threshold: number;
  passed: boolean;
}

interface GenerationRunRow {
  id: string;
  status: string;
  algorithmVersion: string;
  randomSeed: string;
  generatedPaperCount: number;
  optimisationIterations: number;
  startedAt: string;
  completedAt: string | null;
  failureReason: string | null;
}

interface ValidationReport {
  passed: boolean;
  paperCount: number;
  uniquePaperCount: number;
  totalAssignments: number;
  topicViolations: number;
  setterViolations: number;
  duplicateQuestionViolations: number;
  failures: string[];
}

interface CommitmentInfo {
  id: string;
  commitmentHash: string;
  signingKeyId: string;
  publicKeyFingerprint: string;
  isDevKey: boolean;
  createdAt: string;
}

function TrusteeGenerationContent() {
  const searchParams = useSearchParams();
  const initialExamId = searchParams.get("examId") ?? "";

  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [selectedId, setSelectedId] = useState(initialExamId);
  const [fairness, setFairness] = useState<FairnessRow[]>([]);
  const [runs, setRuns] = useState<GenerationRunRow[]>([]);
  const [validation, setValidation] = useState<ValidationReport | null>(null);
  const [commitment, setCommitment] = useState<CommitmentInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    fetch("/api/v1/exams")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = d?.items ?? [];
        setExams(list);
        if (!initialExamId && list[0]) setSelectedId(list[0].id);
      })
      .catch(() => undefined);
  }, [initialExamId]);

  const loadExamGenerationData = useCallback(async (examId: string) => {
    if (!examId) return;
    const [fRes, rRes, vRes, cRes] = await Promise.all([
      fetch(`/api/v1/exams/${examId}/fairness`),
      fetch(`/api/v1/exams/${examId}/generation-runs`),
      fetch(`/api/v1/exams/${examId}/validation`),
      fetch(`/api/v1/exams/${examId}/commitment`),
    ]);
    if (fRes.ok) {
      const d = await fRes.json();
      setFairness(d.reports ?? d.fairnessReports ?? []);
    } else setFairness([]);
    if (rRes.ok) {
      const d = await rRes.json();
      setRuns(d.runs ?? []);
    } else setRuns([]);
    if (vRes.ok) {
      setValidation(await vRes.json());
    } else setValidation(null);
    if (cRes.ok) {
      const d = await cRes.json();
      setCommitment(d.commitment ?? d);
    } else setCommitment(null);
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const t = setTimeout(() => void loadExamGenerationData(selectedId), 0);
    return () => clearTimeout(t);
  }, [selectedId, loadExamGenerationData]);

  async function triggerAction(endpoint: string, label: string) {
    if (!selectedId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${selectedId}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: `${label} failed: ${d?.error?.message ?? res.status}` });
      } else {
        setFeedback({ tone: "success", message: `${label} completed.` });
        await loadExamGenerationData(selectedId);
        const exRes = await fetch("/api/v1/exams");
        if (exRes.ok) setExams((await exRes.json()).items ?? []);
      }
    } finally {
      setBusy(false);
    }
  }

  const currentExam = exams.find((e) => e.id === selectedId);

  return (
    <div className="space-y-8">
      <PageHeader
        badge="IRT fairness engine"
        title="Paper generation & fairness validation"
        description="Generate 500 unique 90-question papers, verify full-precision expected score spread <= 0.5 at theta in {-1, 0, +1}, and freeze SHA-256 + Ed25519 commitments. Question plaintext stays hidden."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <Panel title="Select examination">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="w-full max-w-md">
            <FieldLabel htmlFor="gen-exam">Examination</FieldLabel>
            <SelectInput
              id="gen-exam"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {exams.length === 0 && <option value="">No examinations found</option>}
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.status})
                </option>
              ))}
            </SelectInput>
          </div>
          {currentExam && (
            <div className="flex flex-wrap gap-2">
              {["DRAFT", "SCHEDULED", "FAILED", "GENERATED", "VALIDATED"].includes(currentExam.status) && (
                <ActionButton
                  variant="primary"
                  disabled={busy}
                  onClick={() => triggerAction("generate", "Generate 500 papers")}
                >
                  Generate &amp; optimise 500 papers
                </ActionButton>
              )}
              {["GENERATED", "VALIDATED"].includes(currentExam.status) && (
                <ActionButton
                  variant="secondary"
                  disabled={busy}
                  onClick={() => triggerAction("validate", "Independent validation")}
                >
                  Run independent validator
                </ActionButton>
              )}
              {currentExam.status === "VALIDATED" && (
                <ActionButton
                  variant="primary"
                  disabled={busy || !validation?.passed}
                  onClick={() => triggerAction("freeze", "Freeze & sign Ed25519 commitment")}
                >
                  Freeze &amp; sign commitment
                </ActionButton>
              )}
              {commitment && (
                <ActionButton
                  variant="secondary"
                  disabled={busy}
                  onClick={() => triggerAction("commitment/verify", "Verify Ed25519 commitment")}
                >
                  Verify commitment
                </ActionButton>
              )}
            </div>
          )}
        </div>
      </Panel>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Generated Papers"
          value={validation?.paperCount ?? 0}
          hint={`${validation?.uniquePaperCount ?? 0} unique question sets`}
        />
        <MetricTile
          label="Assignments"
          value={validation?.totalAssignments?.toLocaleString() ?? 0}
          hint="Expected: 45,000"
        />
        <MetricTile
          label="Validation Status"
          value={validation ? (validation.passed ? "PASSED" : "FAILED") : "NOT RUN"}
          hint={`Topic err: ${validation?.topicViolations ?? 0} · Setter err: ${validation?.setterViolations ?? 0}`}
        />
        <MetricTile
          label="Frozen Commitment"
          value={commitment ? commitment.signingKeyId : "UNFROZEN"}
          hint={commitment ? `Hash ${commitment.commitmentHash.slice(0, 12)}…` : "Freeze after validation"}
        />
      </div>

      <Panel
        title="1PL IRT expected-score fairness validation"
        subtitle="P(correct | theta, b) = 1 / (1 + exp(-(theta - b))). Every ability level must achieve spread <= 0.5000 without rounding."
      >
        {fairness.length === 0 ? (
          <EmptyState
            title="No fairness reports yet"
            description="Run generation to evaluate all 500 papers across theta = -1, 0, and +1."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {fairness.map((f) => (
              <div
                key={f.abilityLevel}
                className="rounded-md border border-[#27272A] bg-[#09090B] p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[12px] text-[#A1A1AA]">
                    Ability &theta; = {f.abilityLevel > 0 ? `+${f.abilityLevel}` : f.abilityLevel}
                  </span>
                  <StatusPill tone={f.passed ? "success" : "danger"} label={f.passed ? "PASS" : "FAIL"} />
                </div>
                <div className="font-mono text-[22px] font-semibold text-[#FAFAFA] tabular-nums">
                  {f.scoreSpread.toFixed(4)}
                </div>
                <div className="font-mono text-[11px] text-[#71717A] space-y-0.5">
                  <div>Min: {f.minimumExpectedScore.toFixed(4)} · Max: {f.maximumExpectedScore.toFixed(4)}</div>
                  <div>Mean: {f.meanExpectedScore.toFixed(4)} · Limit: &le; {f.threshold}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Generation runs history">
        {runs.length === 0 ? (
          <EmptyState title="No generation runs" description="Historical runs and seeds appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[#27272A] font-mono text-[11px] uppercase text-[#71717A]">
                  <th className="py-2 pr-4">Run ID</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Algorithm / Seed</th>
                  <th className="py-2 pr-4">Papers / Swaps</th>
                  <th className="py-2">Completed / Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-4 font-mono text-[#FAFAFA]">{r.id}</td>
                    <td className="py-2.5 pr-4">
                      <StatusPill
                        tone={r.status === "COMPLETED" ? "success" : r.status === "FAILED" ? "danger" : "neutral"}
                        label={r.status}
                      />
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[#A1A1AA]">
                      {r.algorithmVersion} · {r.randomSeed}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[#A1A1AA]">
                      {r.generatedPaperCount} · {r.optimisationIterations} iters
                    </td>
                    <td className="py-2.5 font-mono text-[#71717A]">
                      {r.failureReason ?? (r.completedAt ? r.completedAt.slice(0, 19).replace("T", " ") : "Running")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

export default function TrusteeGenerationPage() {
  return (
    <Suspense
      fallback={
        <div className="font-mono text-[12px] text-[#A1A1AA]">
          Loading generation console...
        </div>
      }
    >
      <TrusteeGenerationContent />
    </Suspense>
  );
}
