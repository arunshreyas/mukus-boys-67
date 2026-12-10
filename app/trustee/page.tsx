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
} from "@/components/ui/Primitives";

interface ReleaseSummary {
  examId: string;
  name: string;
  status: string;
  releaseTime: string;
  startTime: string;
  commitment: { commitmentHash: string; signingKeyId: string } | null;
  fairnessReports: Array<{
    abilityLevel: number;
    scoreSpread: number;
    threshold: number;
    passed: boolean;
  }>;
  distributionReadiness: Record<string, number>;
  approvalCount: number;
  requiredApprovals: number;
}

const TRUSTEE_NAV = [
  { href: "/trustee", label: "Release Governance" },
  { href: "/portal", label: "Portal Switcher" },
] as const;

export default function TrusteePortalPage() {
  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [selectedId, setSelectedId] = useState("");
  const [summary, setSummary] = useState<ReleaseSummary | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/v1/exams?page=1&pageSize=20")
      .then((r) => r.json())
      .then((d) => {
        const list = d.items ?? d.exams ?? [];
        setExams(list);
        if (list[0]) setSelectedId(list[0].id);
      })
      .catch(() => undefined);
  }, []);

  const loadSummary = useCallback(async (examId: string) => {
    if (!examId) return;
    const res = await fetch(`/api/v1/exams/${examId}/release-status`);
    if (res.ok) {
      setSummary(await res.json());
    }
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const timer = setTimeout(() => {
      void loadSummary(selectedId);
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedId, loadSummary]);

  async function handleApprove() {
    if (!summary?.commitment?.commitmentHash) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/exams/${summary.examId}/approvals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        commitmentHash: summary.commitment.commitmentHash,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({
        tone: "error",
        message: data?.error?.message ?? "Approval rejected",
      });
      return;
    }
    setFeedback({
      tone: "success",
      message: `Signed approval recorded (${data.totalValidApprovals}/${data.requiredApprovals}). Release remains gated by the Trusted-Time Authority until T.`,
    });
    loadSummary(summary.examId);
  }

  return (
    <PortalShell roleLabel="TRUSTEE" navItems={TRUSTEE_NAV}>
      <div className="space-y-8">
        <PageHeader
          badge="3-of-5 Shamir threshold"
          title="Trustee release authorisation"
          description="Verify canonical assignment commitments, psychometric fairness validation, and distribution readiness before signing your release share. Question plaintext is never accessible here."
        />

        {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

        <Panel title="Select examination commitment">
          <div className="max-w-md">
            <FieldLabel htmlFor="trustee-exam">Examination</FieldLabel>
            <SelectInput
              id="trustee-exam"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {exams.length === 0 && <option value="">No examinations loaded</option>}
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.status})
                </option>
              ))}
            </SelectInput>
          </div>
        </Panel>

        {!summary ? (
          <EmptyState
            title="Select an examination"
            description="Sign in with a TRUSTEE account to review commitment metadata and submit your Shamir share approval."
          />
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <MetricTile
                label="Approvals Collected"
                value={`${summary.approvalCount} / ${summary.requiredApprovals}`}
                hint="Out of 5 independent trustees"
              />
              <MetricTile
                label="Lifecycle Status"
                value={summary.status}
                hint={`Release UTC: ${summary.releaseTime.slice(0, 16).replace("T", " ")}`}
              />
              <MetricTile
                label="Time Gate"
                value="TTA Required"
                hint="Cannot unlock before T"
              />
            </div>

            <Panel
              title="Commitment & fairness verification"
              rightSlot={
                <ActionButton
                  variant="primary"
                  disabled={!summary.commitment}
                  onClick={handleApprove}
                >
                  Approve frozen commitment
                </ActionButton>
              }
            >
              <div className="space-y-4">
                <div className="rounded-md border border-[#27272A] bg-[#09090B] p-3 font-mono text-[12px] text-[#A1A1AA] break-all">
                  Commitment Hash:{" "}
                  <span className="text-[#FAFAFA]">
                    {summary.commitment?.commitmentHash ?? "Not frozen yet"}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {summary.fairnessReports.map((fr) => (
                    <div
                      key={fr.abilityLevel}
                      className="rounded-md border border-[#27272A] bg-[#09090B] p-3 flex items-center justify-between"
                    >
                      <div>
                        <div className="font-mono text-[11px] text-[#71717A]">
                          Ability θ = {fr.abilityLevel > 0 ? `+${fr.abilityLevel}` : fr.abilityLevel}
                        </div>
                        <div className="font-mono text-[14px] text-[#FAFAFA]">
                          Spread: {fr.scoreSpread.toFixed(4)}
                        </div>
                      </div>
                      <StatusPill
                        tone={fr.passed ? "success" : "danger"}
                        label={fr.passed ? "PASS" : "FAIL"}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </Panel>
          </div>
        )}
      </div>
    </PortalShell>
  );
}
