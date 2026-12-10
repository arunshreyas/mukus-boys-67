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

interface ReleaseReadiness {
  examId: string;
  name: string;
  status: string;
  deliveryMode: string;
  releaseTime: string;
  startTime: string;
  serverTime: string;
  commitment: {
    commitmentHash: string;
    signingKeyId: string;
    isDevKey: boolean;
  } | null;
  commitmentVerification: {
    verified: boolean;
    hashMatches: boolean;
    signatureValid: boolean;
    failures: string[];
  };
  approvals: Array<{
    id: string;
    shareIndex: number;
    approvedAt: string;
    trustee: { name: string; email: string | null };
  }>;
  approvalCount: number;
  requiredApprovals: number;
  thresholdReached: boolean;
  tta: {
    authorityId: string;
    status: string;
    authorizedAt: string;
    signatureValid: boolean;
  } | null;
  distributionCounts: Record<string, number>;
  centreConnectivity: Record<string, number>;
  connectivitySources?: { HEARTBEAT: number; SIMULATION: number; NONE: number };
  releasedCentresCount: number;
  releaseChannels?: { ONLINE_API: number; OFFLINE_SMS_COMPACT: number };
  acknowledgementsCount?: number;
  blockers: string[];
  readyToRelease: boolean;
}

function TrusteeReleaseContent() {
  const searchParams = useSearchParams();
  const initialExamId = searchParams.get("examId") ?? "";

  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [selectedId, setSelectedId] = useState(initialExamId);
  const [readiness, setReadiness] = useState<ReleaseReadiness | null>(null);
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

  const loadReadiness = useCallback(async (examId: string, deepVerify = false) => {
    if (!examId) return;
    const res = await fetch(
      `/api/v1/exams/${examId}/release-readiness${deepVerify ? "?deepVerify=true" : ""}`
    );
    if (res.ok) {
      setReadiness(await res.json());
    }
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const t = setTimeout(() => void loadReadiness(selectedId), 0);
    return () => clearTimeout(t);
  }, [selectedId, loadReadiness]);

  async function runStage(endpoint: "encrypt" | "distribute", label: string) {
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
        setFeedback({ tone: "success", message: `${label} succeeded.` });
        await loadReadiness(selectedId);
      }
    } finally {
      setBusy(false);
    }
  }

  const distTotal = readiness
    ? Object.values(readiness.distributionCounts).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Pre-release governance"
        title="Distribution & release readiness"
        description="Monitor AES-256-GCM package encryption, 500-centre offline/online package distribution, 3-of-5 Shamir trustee approvals, and Independent Trusted-Time Authority gating."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <Panel title="Select examination">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="w-full max-w-md">
            <FieldLabel htmlFor="rel-exam">Examination</FieldLabel>
            <SelectInput
              id="rel-exam"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {exams.length === 0 && <option value="">No examinations</option>}
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.status})
                </option>
              ))}
            </SelectInput>
          </div>
          {readiness && (
            <div className="flex flex-wrap gap-2">
              {readiness.status === "FROZEN" && (
                <ActionButton
                  variant="primary"
                  disabled={busy}
                  onClick={() => runStage("encrypt", "Encrypt 500 papers")}
                >
                  Encrypt 500 packages
                </ActionButton>
              )}
              {readiness.status === "ENCRYPTED" && (
                <ActionButton
                  variant="primary"
                  disabled={busy}
                  onClick={() => runStage("distribute", "Distribute packages")}
                >
                  Distribute to 500 centres
                </ActionButton>
              )}
              <ActionButton
                variant="secondary"
                disabled={busy}
                onClick={() => loadReadiness(selectedId, true)}
              >
                Deep verify 45k commitment
              </ActionButton>
            </div>
          )}
        </div>
      </Panel>

      {!readiness ? (
        <EmptyState
          title="Select an examination"
          description="Choose an examination above to inspect encryption, distribution, and release readiness."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Lifecycle State"
              value={readiness.status}
              hint={`Release UTC: ${readiness.releaseTime.slice(0, 16).replace("T", " ")}`}
            />
            <MetricTile
              label="Distributed Packages"
              value={`${distTotal} / 500`}
              hint={`Available: ${readiness.distributionCounts.AVAILABLE ?? 0} · Verified: ${readiness.distributionCounts.VERIFIED ?? 0}`}
            />
            <MetricTile
              label="Trustee Threshold"
              value={`${readiness.approvalCount} / ${readiness.requiredApprovals}`}
              hint={readiness.thresholdReached ? "3-of-5 threshold met" : "Awaiting trustees"}
            />
            <MetricTile
              label="Trusted-Time Gate"
              value={readiness.tta ? readiness.tta.status : "LOCKED (< T)"}
              hint={`${readiness.releasedCentresCount} unlocked (API ${readiness.releaseChannels?.ONLINE_API ?? 0} · SMS ${readiness.releaseChannels?.OFFLINE_SMS_COMPACT ?? 0}) · ${readiness.acknowledgementsCount ?? 0} ack`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel
              title="Release prerequisites & blockers"
              rightSlot={
                <StatusPill
                  tone={readiness.readyToRelease ? "success" : "warning"}
                  label={readiness.readyToRelease ? "READY TO RELEASE" : "BLOCKED / GATED"}
                />
              }
            >
              {readiness.blockers.length === 0 ? (
                <p className="text-[13px] text-[#86EFAC]">
                  All cryptographic commitments, 3-of-5 trustee approvals, distribution readiness, and release-time requirements are satisfied.
                </p>
              ) : (
                <ul className="space-y-2 text-[13px] text-[#FCD34D]">
                  {readiness.blockers.map((b, i) => (
                    <li
                      key={i}
                      className="rounded border border-[#F59E0B]/30 bg-[#09090B] px-3 py-2 font-mono text-[12px]"
                    >
                      {b}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 pt-3 border-t border-[#27272A] text-[12px] text-[#71717A]">
                Trustee governance UI enforces server-side release gates and never includes a unilateral bypass before T.
              </div>
            </Panel>

            <Panel title="Centre distribution & connectivity matrix">
              <div className="space-y-4">
                <div>
                  <div className="font-mono text-[11px] uppercase text-[#71717A] mb-2">
                    Package delivery states
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-[12px]">
                    {["PENDING", "AVAILABLE", "DOWNLOADED", "VERIFIED", "FAILED"].map((st) => (
                      <div key={st} className="rounded border border-[#27272A] bg-[#09090B] p-2.5">
                        <div className="text-[10px] text-[#71717A]">{st}</div>
                        <div className="text-[16px] text-[#FAFAFA] font-semibold">
                          {readiness.distributionCounts[st] ?? 0}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="font-mono text-[11px] uppercase text-[#71717A] mb-2">
                    Centre connectivity breakdown ({readiness.connectivitySources ? `Live: ${readiness.connectivitySources.HEARTBEAT} · Sim: ${readiness.connectivitySources.SIMULATION}` : "500 centres"})
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-[12px]">
                    {["ONLINE", "OFFLINE", "UNKNOWN"].map((ct) => (
                      <div key={ct} className="rounded border border-[#27272A] bg-[#09090B] p-2.5">
                        <div className="text-[10px] text-[#71717A]">{ct}</div>
                        <div className="text-[16px] text-[#FAFAFA] font-semibold">
                          {readiness.centreConnectivity[ct] ?? 0}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </Panel>
          </div>

          <Panel title="Signed commitment & trustee approvals">
            <div className="space-y-4">
              <div className="rounded border border-[#27272A] bg-[#09090B] p-3 font-mono text-[12px] text-[#A1A1AA] break-all">
                Commitment:{" "}
                <span className="text-[#FAFAFA]">
                  {readiness.commitment?.commitmentHash ?? "Not frozen"}
                </span>{" "}
                · Signature:{" "}
                <span className={readiness.commitmentVerification.signatureValid ? "text-[#22C55E]" : "text-[#FCA5A5]"}>
                  {readiness.commitmentVerification.signatureValid ? "VERIFIED" : "UNVERIFIED"}
                </span>
              </div>
              {readiness.approvals.length === 0 ? (
                <EmptyState
                  title="No trustee approvals yet"
                  description="Approved trustees and their Shamir share indices appear here."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {readiness.approvals.map((app) => (
                    <div
                      key={app.id}
                      className="rounded border border-[#27272A] bg-[#09090B] p-3 text-[12px]"
                    >
                      <div className="font-medium text-[#FAFAFA]">{app.trustee.name}</div>
                      <div className="font-mono text-[11px] text-[#71717A]">
                        Share #{app.shareIndex} · {app.approvedAt.slice(0, 16).replace("T", " ")} UTC
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}

export default function TrusteeReleasePage() {
  return (
    <Suspense fallback={<div className="font-mono text-[12px] text-[#A1A1AA]">Loading release monitor...</div>}>
      <TrusteeReleaseContent />
    </Suspense>
  );
}
