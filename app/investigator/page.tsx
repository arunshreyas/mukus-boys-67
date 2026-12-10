"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PortalShell } from "@/components/ui/PortalShell";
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
  TextArea,
} from "@/components/ui/Primitives";

interface LeakCaseRow {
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
  }>;
}

interface IncidentRow {
  id: string;
  incidentType: string;
  severity: string;
  status: string;
  description: string;
}

const INV_NAV = [
  { href: "/investigator", label: "Forensics & Incidents" },
  { href: "/portal", label: "Portal Switcher" },
] as const;

export default function InvestigatorPortalPage() {
  const [exams, setExams] = useState<Array<{ id: string; name: string }>>([]);
  const [examId, setExamId] = useState("");
  const [evidenceText, setEvidenceText] = useState("");
  const [cases, setCases] = useState<LeakCaseRow[]>([]);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    const [exRes, lkRes, incRes] = await Promise.all([
      fetch("/api/v1/exams?page=1&pageSize=20"),
      fetch("/api/v1/leaks"),
      fetch("/api/v1/incidents?page=1&pageSize=15"),
    ]);
    if (exRes.ok) {
      const d = await exRes.json();
      const list = d.items ?? d.exams ?? [];
      setExams(list);
      if (list[0]) setExamId((prev) => prev || list[0].id);
    }
    if (lkRes.ok) {
      const d = await lkRes.json();
      setCases(d.cases ?? []);
    }
    if (incRes.ok) {
      const d = await incRes.json();
      setIncidents(d.items ?? []);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  async function handleRunInvestigation(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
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
      setFeedback({ tone: "error", message: d?.error?.message ?? "Investigation failed" });
      return;
    }
    setEvidenceText("");
    setFeedback({
      tone: "success",
      message: `Leak case ${d.leakCase.id} analysed (${d.leakCase.status}).`,
    });
    loadData();
  }

  async function handleResolveIncident(id: string, status: "INVESTIGATING" | "RESOLVED" | "DISMISSED") {
    const res = await fetch(`/api/v1/incidents/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        resolution: `Reviewed via Investigator Workbench (${status}).`,
      }),
    });
    if (res.ok) {
      setFeedback({ tone: "success", message: `Incident ${id} marked ${status}.` });
      loadData();
    }
  }

  return (
    <PortalShell roleLabel="INVESTIGATOR" navItems={INV_NAV}>
      <div className="space-y-8">
        <PageHeader
          badge="Evidence-based forensics"
          title="Leak attribution & security review"
          description="Submit suspected leaked question text to evaluate competing paper, mixed-source (up to 3 papers), setter-origin, and decoy hypotheses. Heuristic similarity scores never imply proof of guilt."
        />

        {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <MetricTile label="Leak Cases" value={cases.length} hint="Preserved evidence hashes" />
          <MetricTile label="Security Incidents" value={incidents.length} hint="Human review queue" />
          <MetricTile label="Algorithm" value="gp-leak-v1" hint="Exact + token Jaccard" />
        </div>

        <Panel
          title="Submit suspected leak evidence"
          subtitle="Enter one suspected leaked question stem per line. Duplicates are automatically deduplicated before matching."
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
                    {ex.name}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel htmlFor="leak-lines">Suspected leaked items (one per line)</FieldLabel>
              <TextArea
                id="leak-lines"
                rows={5}
                value={evidenceText}
                onChange={(e) => setEvidenceText(e.target.value)}
                placeholder="Paste suspected leaked question prompts..."
                required
              />
            </div>
            <ActionButton type="submit" variant="primary" disabled={!examId}>
              Run leak attribution analysis
            </ActionButton>
          </form>
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <Panel title="Attribution cases" subtitle="Competing hypotheses with explicit limitations.">
            {cases.length === 0 ? (
              <EmptyState
                title="No leak cases submitted"
                description="Submit evidence above to inspect matching hypotheses."
              />
            ) : (
              <div className="space-y-4">
                {cases.map((c) => {
                  const rep = c.reports[0];
                  return (
                    <div
                      key={c.id}
                      className="rounded-md border border-[#27272A] bg-[#09090B] p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] text-[#FAFAFA]">{c.id}</span>
                        <StatusPill
                          tone={c.status === "COMPLETED" ? "success" : "warning"}
                          label={c.status}
                        />
                      </div>
                      {rep && (
                        <div className="font-mono text-[11px] text-[#A1A1AA]">
                          Matched: {rep.matchedCount} · Unmatched/Decoys: {rep.unmatchedCount}
                        </div>
                      )}
                      {c.attributionHypotheses.map((h) => (
                        <div
                          key={h.id}
                          className="rounded border border-[#27272A] bg-[#111113] p-2.5 text-[12px]"
                        >
                          <div className="flex justify-between font-mono text-[#FAFAFA]">
                            <span>#{h.rank} {h.candidateType}</span>
                            <span>Coverage {h.coverageCount} (heuristic {h.heuristicScore})</span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#71717A]">{h.limitations}</p>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          <Panel title="Security incident review" subtitle="Human triage only — automated enforcement is disabled.">
            {incidents.length === 0 ? (
              <EmptyState
                title="No incidents pending"
                description="Premature release blocks and verification failures appear here."
              />
            ) : (
              <div className="space-y-3">
                {incidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="rounded-md border border-[#27272A] bg-[#09090B] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] text-[#FAFAFA]">
                        {inc.incidentType}
                      </span>
                      <StatusPill
                        tone={inc.severity === "CRITICAL" || inc.severity === "HIGH" ? "danger" : "warning"}
                        label={`${inc.severity} · ${inc.status}`}
                      />
                    </div>
                    <p className="text-[12px] text-[#A1A1AA]">{inc.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <ActionButton
                        variant="secondary"
                        onClick={() => handleResolveIncident(inc.id, "INVESTIGATING")}
                        className="px-2.5 py-1 text-[11px]"
                      >
                        Investigate
                      </ActionButton>
                      <ActionButton
                        variant="primary"
                        onClick={() => handleResolveIncident(inc.id, "RESOLVED")}
                        className="px-2.5 py-1 text-[11px]"
                      >
                        Resolve
                      </ActionButton>
                      <ActionButton
                        variant="secondary"
                        onClick={() => handleResolveIncident(inc.id, "DISMISSED")}
                        className="px-2.5 py-1 text-[11px]"
                      >
                        Dismiss
                      </ActionButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </PortalShell>
  );
}
