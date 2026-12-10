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
    revokedAt?: string | null;
    exam: { name: string; status: string };
  }>;
}

export default function TrusteeApprovalsPage() {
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
        badge="3-of-5 Shamir quorum"
        title="Release approvals & approval history"
        description="Submit your independent cryptographic approval for frozen commitments. Quorum satisfaction unlocks Shamir share reconstruction only alongside Trusted-Time Authority authorisation at T."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Pending Your Vote"
          value={pendingForMe.length}
          hint="Encrypted / distributed"
        />
        <MetricTile
          label="Committed Exams"
          value={frozenOrActive.length}
          hint="Ed25519 manifest signed"
        />
        <MetricTile
          label="Your Approvals Cast"
          value={overview?.myApprovals.length ?? 0}
          hint="Bound to commitment hashes"
        />
        <MetricTile
          label="Threshold Policy"
          value="3 of 5"
          hint="Distinct trustee votes required"
        />
      </div>

      <Panel
        title="Examinations awaiting or holding commitments"
        subtitle="Each approval binds cryptographically to (examId, commitmentHash, policyId). Modifying or regenerating a paper batch invalidates prior approvals."
      >
        {frozenOrActive.length === 0 ? (
          <EmptyState
            title="No frozen examination commitments"
            description="Schedule, validate, freeze, and encrypt an examination first; committed exams appear here for quorum approval."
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
                        Release {new Date(ex.releaseTime).toLocaleString()} · State {ex.status}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        tone={ex.thresholdReached ? "success" : "warning"}
                        label={`Quorum ${ex.approvalCount}/${ex.requiredApprovals}`}
                      />
                      <StatusPill
                        tone={allFairPass ? "success" : "danger"}
                        label={allFairPass ? "FAIRNESS PASS" : "CHECK FAIRNESS"}
                      />
                      <StatusPill
                        tone={ex.trustedTimeAuthorization ? "success" : "neutral"}
                        label={ex.trustedTimeAuthorization ? "TTA AUTHORISED" : "LOCKED UNTIL T"}
                      />
                    </div>
                  </div>

                  <div className="rounded border border-[#27272A] bg-[#111113] px-3 py-2 font-mono text-[11px] text-[#A1A1AA] break-all">
                    Commitment SHA-256:{" "}
                    <span className="text-[#FAFAFA]">
                      {ex.assignmentCommitment?.commitmentHash}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                    <div className="font-mono text-[#A1A1AA]">
                      Encrypted Packages: {ex._count.encryptedPackages}/500
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={`/trustee/commitments?examId=${ex.id}`}
                        className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
                      >
                        Inspect commitment
                      </Link>
                      <Link
                        href={`/trustee/exams/${ex.id}`}
                        className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
                      >
                        Exam cockpit
                      </Link>
                      {ex.iHaveApprovedCurrentCommitment ? (
                        <StatusPill tone="success" label="YOU APPROVED" />
                      ) : (
                        <ActionButton
                          variant="primary"
                          disabled={!canApprove || busyId === ex.id}
                          onClick={() => handleApprove(ex)}
                        >
                          {canApprove ? "Sign & approve release" : `Encrypt first (${ex.status})`}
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

      <Panel title="My historical approval decisions" subtitle="Immutable log of shares released under your trustee key.">
        {!overview || overview.myApprovals.length === 0 ? (
          <EmptyState
            title="No approvals cast yet"
            description="Your signed release approvals appear here with share index and bound commitment hash."
          />
        ) : (
          <div className="divide-y divide-[#27272A]">
            {overview.myApprovals.map((app) => (
              <div key={app.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-medium text-[#FAFAFA]">{app.exam.name}</div>
                  <div className="font-mono text-[11px] text-[#71717A] break-all">
                    Commitment {app.commitmentHash.slice(0, 24)}… · {app.approvedAt.slice(0, 19).replace("T", " ")} UTC
                  </div>
                </div>
                <StatusPill
                  tone={app.revokedAt ? "danger" : "success"}
                  label={app.revokedAt ? "REVOKED" : `Share #${app.shareIndex}`}
                />
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
