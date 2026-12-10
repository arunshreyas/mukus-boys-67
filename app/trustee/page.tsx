"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  MetricTile,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/ui/Primitives";

interface TrusteeExam {
  id: string;
  name: string;
  deliveryMode: string;
  status: string;
  releaseTime: string;
  startTime: string;
  approvalCount: number;
  requiredApprovals: number;
  thresholdReached: boolean;
  iHaveApprovedCurrentCommitment: boolean;
  assignmentCommitment: {
    commitmentHash: string;
    signingKeyId: string;
  } | null;
  fairnessReports: Array<{
    abilityLevel: number;
    scoreSpread: number;
    passed: boolean;
  }>;
  trustedTimeAuthorization: {
    status: string;
    authorizedAt: string;
  } | null;
  _count: {
    encryptedPackages: number;
    paperDistributions: number;
  };
}

interface TrusteeOverview {
  trustee: { id: string; name: string; email: string | null };
  exams: TrusteeExam[];
  myApprovals: Array<{
    id: string;
    examId: string;
    shareIndex: number;
    commitmentHash: string;
    approvedAt: string;
    exam: { name: string; status: string };
  }>;
  incidents: Array<{
    id: string;
    incidentType: string;
    severity: string;
    status: string;
    description: string;
  }>;
}

export default function TrusteeDashboardPage() {
  const [overview, setOverview] = useState<TrusteeOverview | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const loadOverview = useCallback(async () => {
    const res = await fetch("/api/v1/trustee/overview");
    if (res.ok) {
      setOverview(await res.json());
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadOverview(), 0);
    return () => clearTimeout(t);
  }, [loadOverview]);

  async function handleApprove(exam: TrusteeExam) {
    if (!exam.assignmentCommitment?.commitmentHash) return;
    setBusyId(exam.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${exam.id}/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commitmentHash: exam.assignmentCommitment.commitmentHash,
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? "Approval rejected" });
      } else {
        setFeedback({
          tone: "success",
          message: `Signed approval recorded (${d.totalValidApprovals}/${d.requiredApprovals}). Papers remain sealed until Trusted-Time Authority authorisation at T.`,
        });
        await loadOverview();
      }
    } finally {
      setBusyId(null);
    }
  }

  const frozenOrActive =
    overview?.exams.filter((e) => e.assignmentCommitment !== null) ?? [];
  const pendingForMe = frozenOrActive.filter(
    (e) =>
      !e.iHaveApprovedCurrentCommitment &&
      ["ENCRYPTED", "DISTRIBUTED"].includes(e.status)
  );

  return (
    <div className="space-y-8">
      <PageHeader
        badge="3-of-5 Shamir threshold"
        title={overview ? `Trustee console · ${overview.trustee.name}` : "Trustee approval console"}
        description="Verify frozen assignment commitments and fairness outcomes before releasing your threshold key share. Question plaintext is strictly inaccessible, and trustee approvals never bypass the Independent Trusted-Time Authority before T."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Pending Your Approval"
          value={pendingForMe.length}
          hint="Encrypted / distributed cycles"
        />
        <MetricTile
          label="Committed Examinations"
          value={frozenOrActive.length}
          hint="Verified SHA-256 manifests"
        />
        <MetricTile
          label="Your Past Approvals"
          value={overview?.myApprovals.length ?? 0}
          hint="Bound to exact commitment hashes"
        />
        <MetricTile
          label="Flagged Incidents"
          value={overview?.incidents.length ?? 0}
          hint="Recent security alerts"
        />
      </div>

      <Panel
        title="Examinations awaiting or holding commitments"
        subtitle="Approvals are cryptographically bound to the exact frozen assignment commitment hash and release policy."
      >
        {frozenOrActive.length === 0 ? (
          <EmptyState
            title="No frozen examination commitments"
            description="Once an administrator freezes and encrypts an examination, it will appear here for trustee review."
          />
        ) : (
          <div className="space-y-4">
            {frozenOrActive.map((ex) => {
              const allFairPass =
                ex.fairnessReports.length === 3 &&
                ex.fairnessReports.every((r) => r.passed);
              const canApprove =
                !ex.iHaveApprovedCurrentCommitment &&
                ["ENCRYPTED", "DISTRIBUTED"].includes(ex.status);

              return (
                <div
                  key={ex.id}
                  className="rounded-lg border border-[#27272A] bg-[#09090B] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-[15px] font-semibold text-[#FAFAFA]">{ex.name}</div>
                      <div className="font-mono text-[11px] text-[#71717A]">
                        {ex.id} · Release {ex.releaseTime.slice(0, 19).replace("T", " ")} UTC
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        tone={ex.thresholdReached ? "success" : "warning"}
                        label={`Approvals ${ex.approvalCount}/${ex.requiredApprovals}`}
                      />
                      <StatusPill
                        tone={allFairPass ? "success" : "danger"}
                        label={allFairPass ? "FAIRNESS PASS" : "CHECK FAIRNESS"}
                      />
                      <StatusPill label={ex.status} />
                    </div>
                  </div>

                  <div className="rounded border border-[#27272A] bg-[#111113] px-3 py-2 font-mono text-[11px] text-[#A1A1AA] break-all">
                    Commitment Hash:{" "}
                    <span className="text-[#FAFAFA]">
                      {ex.assignmentCommitment?.commitmentHash}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                    <div className="font-mono text-[#A1A1AA]">
                      Packages: {ex._count.encryptedPackages}/500 · TTA:{" "}
                      {ex.trustedTimeAuthorization ? ex.trustedTimeAuthorization.status : "LOCKED UNTIL T"}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={`/trustee/commitments?examId=${ex.id}`}
                        className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
                      >
                        Inspect commitment
                      </Link>
                      {ex.iHaveApprovedCurrentCommitment ? (
                        <StatusPill tone="success" label="YOU APPROVED" />
                      ) : (
                        <ActionButton
                          variant="primary"
                          disabled={!canApprove || busyId === ex.id}
                          onClick={() => handleApprove(ex)}
                        >
                          {canApprove ? "Sign & approve release" : `Awaiting state (${ex.status})`}
                        </ActionButton>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
