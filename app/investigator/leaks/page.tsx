"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
  TextArea,
} from "@/components/ui/Primitives";

interface LeakCaseSummary {
  id: string;
  examId: string;
  evidenceHash: string;
  status: string;
  createdAt: string;
  attributionHypotheses: Array<{
    id: string;
    candidateType: string;
    candidateIds: string[];
    coverageCount: number;
    heuristicScore: number;
    limitations: string;
    rank: number;
  }>;
  reports: Array<{
    matchedCount: number;
    unmatchedCount: number;
    decoyCount: number;
    algorithmVersion: string;
  }>;
}

interface LeakCaseDetail {
  leakCase: LeakCaseSummary & {
    evidences: Array<{
      id: string;
      itemIndex: number;
      rawText: string;
      normalizedText: string;
      fingerprint: string;
    }>;
    matches: Array<{
      id: string;
      evidenceIndex: number;
      questionId: string | null;
      matchType: string;
      similarity: number;
      isAmbiguous: boolean;
    }>;
  };
  exam: { id: string; name: string; status: string; releaseTime: string } | null;
  matchedQuestionMetadata: Record<
    string,
    { id: string; setterId: string; version: number; topic: { code: string; name: string } }
  >;
}

export default function InvestigatorLeaksPage() {
  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [examId, setExamId] = useState("");
  const [evidenceText, setEvidenceText] = useState("");
  const [cases, setCases] = useState<LeakCaseSummary[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<LeakCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadDetail = useCallback(async (caseId: string) => {
    const res = await fetch(`/api/v1/leaks/${caseId}`);
    if (res.ok) {
      setSelectedDetail(await res.json());
    }
  }, []);

  const loadCases = useCallback(async () => {
    setLoading(true);
    try {
      const [exRes, lkRes] = await Promise.all([
        fetch("/api/v1/exams?page=1&pageSize=30"),
        fetch("/api/v1/leaks"),
      ]);
      if (exRes.ok) {
        const d = await exRes.json();
        const list = d.items ?? d.exams ?? [];
        setExams(list);
        if (list[0]) setExamId((prev) => prev || list[0].id);
      }
      if (lkRes.ok) {
        const d = await lkRes.json();
        const list: LeakCaseSummary[] = d.cases ?? [];
        setCases(list);
        if (list[0]) {
          await loadDetail(list[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [loadDetail]);

  useEffect(() => {
    const t = setTimeout(() => void loadCases(), 0);
    return () => clearTimeout(t);
  }, [loadCases]);

  async function handleRunInvestigation(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setRunning(true);
    try {
      const items = evidenceText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/v1/leaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examId, items }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          tone: "error",
          message: d?.error?.message ?? "Leak attribution analysis failed",
        });
        return;
      }
      setEvidenceText("");
      setFeedback({
        tone: "success",
        message: `Leak case ${d.leakCase.id} analysed (${d.leakCase.status}).`,
      });
      await loadCases();
      await loadDetail(d.leakCase.id);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Attribution & uncertainty"
        title="Leak attribution engine"
        description="Analyse 20–90 suspected leaked items against an examination's frozen paper mappings and setter roster. Supports single-paper, bounded 3-paper mixtures, setter-origin hypotheses, up to 10% word edits, and 20% decoys. Heuristic similarity scores are never claims of legal guilt."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile label="Saved Cases" value={cases.length} hint="Evidence hashed with SHA-256" />
        <MetricTile
          label="Selected Matched"
          value={selectedDetail?.leakCase.reports[0]?.matchedCount ?? 0}
          hint="Exact + fuzzy Jaccard"
        />
        <MetricTile
          label="Unmatched / Decoys"
          value={selectedDetail?.leakCase.reports[0]?.unmatchedCount ?? 0}
          hint="Fabricated or edited items"
        />
        <MetricTile label="Matcher" value="gp-leak-jaccard-v1" hint="Discriminative set cover" />
      </div>

      <Panel
        title="Submit suspected leak evidence"
        subtitle="Paste one suspected leaked item per line (up to 120 items). Duplicate stems are normalized and deduplicated before fingerprinting."
      >
        <form onSubmit={handleRunInvestigation} className="space-y-4">
          <div className="max-w-md">
            <FieldLabel htmlFor="leak-exam">Target examination</FieldLabel>
            <SelectInput
              id="leak-exam"
              value={examId}
              onChange={(e) => setExamId(e.target.value)}
            >
              {exams.length === 0 && <option value="">No examinations found</option>}
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.status})
                </option>
              ))}
            </SelectInput>
          </div>
          <div>
            <FieldLabel htmlFor="leak-text">Suspected leaked items (one per line)</FieldLabel>
            <TextArea
              id="leak-text"
              rows={5}
              value={evidenceText}
              onChange={(e) => setEvidenceText(e.target.value)}
              placeholder="Paste leaked question stems (supports minor word edits and decoy lines)..."
              required
            />
          </div>
          <ActionButton type="submit" variant="primary" disabled={!examId || running}>
            {running ? "Analysing evidence..." : "Run attribution analysis"}
          </ActionButton>
        </form>
      </Panel>

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <Panel title={`Cases (${cases.length})`} className="lg:col-span-1">
            {cases.length === 0 ? (
              <EmptyState
                title="No leak cases yet"
                description="Submit evidence above to create a SHA-256 preserved case."
              />
            ) : (
              <div className="space-y-2.5">
                {cases.map((c) => {
                  const selected = selectedDetail?.leakCase.id === c.id;
                  const rep = c.reports[0];
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void loadDetail(c.id)}
                      className={`w-full text-left rounded-md border p-3 transition-colors cursor-pointer ${
                        selected
                          ? "border-[#FAFAFA] bg-[#18181B]"
                          : "border-[#27272A] bg-[#09090B] hover:border-[#3F3F46]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-[#FAFAFA] truncate">{c.id}</span>
                        <StatusPill
                          tone={c.status === "COMPLETED" ? "success" : "warning"}
                          label={c.status}
                        />
                      </div>
                      <div className="font-mono text-[11px] text-[#71717A] mt-1">
                        {rep ? `${rep.matchedCount} matched · ${rep.unmatchedCount} unmatched` : "Pending"}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Panel>

          <Panel
            title={selectedDetail ? `Case ${selectedDetail.leakCase.id}` : "Case report"}
            subtitle={
              selectedDetail
                ? `Evidence SHA-256: ${selectedDetail.leakCase.evidenceHash.slice(0, 24)}...`
                : "Select a leak case to inspect competing hypotheses and item matches."
            }
            className="lg:col-span-2"
          >
            {!selectedDetail ? (
              <EmptyState
                title="No case selected"
                description="Choose a case on the left to review matched items and hypotheses."
              />
            ) : (
              <div className="space-y-6">
                <div className="space-y-2.5">
                  <div className="font-mono text-[11px] uppercase text-[#71717A]">
                    Competing Attribution Hypotheses
                  </div>
                  {selectedDetail.leakCase.attributionHypotheses.map((h) => (
                    <div
                      key={h.id}
                      className="rounded-md border border-[#27272A] bg-[#09090B] p-3.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[12px]">
                        <span className="text-[#FAFAFA] font-semibold">
                          #{h.rank} {h.candidateType}
                        </span>
                        <StatusPill
                          tone={h.heuristicScore >= 0.7 ? "warning" : "neutral"}
                          label={`Coverage ${h.coverageCount} · Heuristic ${h.heuristicScore}`}
                        />
                      </div>
                      <div className="font-mono text-[11px] text-[#A1A1AA]">
                        Candidate IDs: {h.candidateIds.join(", ") || "—"}
                      </div>
                      <p className="text-[12px] text-[#71717A]">{h.limitations}</p>
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5">
                  <div className="font-mono text-[11px] uppercase text-[#71717A]">
                    Evidence Items &amp; Matching Breakdown ({selectedDetail.leakCase.evidences.length})
                  </div>
                  <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                    {selectedDetail.leakCase.evidences.map((ev) => {
                      const match = selectedDetail.leakCase.matches.find(
                        (m) => m.evidenceIndex === ev.itemIndex
                      );
                      const qMeta =
                        match?.questionId
                          ? selectedDetail.matchedQuestionMetadata[match.questionId]
                          : undefined;
                      return (
                        <div
                          key={ev.id}
                          className="rounded border border-[#27272A] bg-[#09090B] p-3 text-[12px] space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-[#71717A]">
                              Item #{ev.itemIndex + 1} · {ev.fingerprint.slice(0, 12)}…
                            </span>
                            <StatusPill
                              tone={
                                match?.matchType === "EXACT"
                                  ? "success"
                                  : match?.matchType === "FUZZY"
                                  ? "warning"
                                  : "danger"
                              }
                              label={
                                match
                                  ? `${match.matchType} (${match.similarity})${match.isAmbiguous ? " · AMBIGUOUS" : ""}`
                                  : "UNMATCHED"
                              }
                            />
                          </div>
                          <p className="text-[#FAFAFA] line-clamp-2">{ev.rawText}</p>
                          {qMeta && (
                            <div className="font-mono text-[11px] text-[#A1A1AA]">
                              Question {qMeta.id} · Topic {qMeta.topic.code} · Setter {qMeta.setterId} (v{qMeta.version})
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
