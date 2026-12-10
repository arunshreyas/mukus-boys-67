"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ActionButton,
  ConfirmModal,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  LifecycleTimeline,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  StatusPill,
  TextArea,
} from "@/components/ui/Primitives";

interface ExamDetailResponse {
  id: string;
  name: string;
  description: string | null;
  deliveryMode: string;
  status: string;
  releaseTime: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  questionCount: number;
  questionsPerTopic: number;
  maxQuestionsPerSetter: number;
  fairnessThreshold: number;
  requiredTrusteeApprovals: number;
  frozenAt: string | null;
  _count: {
    papers: number;
    examCentres: number;
    generationRuns: number;
  };
}

interface ReadinessResponse {
  status: string;
  serverTime: string;
  blockers: string[];
  readyToRelease: boolean;
  commitment: { commitmentHash: string; signingKeyId?: string } | null;
  commitmentVerification?: {
    verified: boolean;
    hashMatches: boolean;
    signatureValid: boolean;
    failures: string[];
  };
  approvals: Array<{ trustee: { name: string }; shareIndex: number }>;
  approvalCount: number;
  requiredApprovals: number;
  thresholdReached: boolean;
  distributionCounts: Record<string, number>;
  tta: { status: string; authorizedAt?: string; authorityId?: string; signatureValid?: boolean } | null;
  centreConnectivity: Record<string, number>;
  connectivitySources?: { HEARTBEAT: number; SIMULATION: number; NONE: number };
  latestConnectivitySnapshot?: {
    snapshotAt: string;
    snapshotSeed: string | null;
    online: number;
    offline: number;
    unknown: number;
    liveHeartbeatCount: number;
    simulationCount: number;
  } | null;
  examCentresCount?: number;
  generatedPapersCount?: number;
  validatedFairnessCount?: number;
  releasedCentresCount?: number;
  releaseChannels?: { ONLINE_API: number; OFFLINE_SMS_COMPACT: number };
  acknowledgementsCount?: number;
  studentStats?: {
    enrolledCount: number;
    submittedAttemptsCount: number;
    publishedResultsCount: number;
  };
  centreExamStats?: {
    totalSeats: number;
    seatsPerCentre: number;
    registeredWorkstationsCount: number;
    registeredCandidatesCount: number;
    presentCandidatesCount: number;
    activeSessionsCount: number;
    submittedAttemptsCount: number;
    evaluatedResultsCount: number;
    publishedResultsCount: number;
    pendingOfflineSyncCount: number;
  };
}

interface FairnessRow {
  abilityLevel: number;
  minimumExpectedScore: number;
  maximumExpectedScore: number;
  meanExpectedScore: number;
  scoreSpread: number;
  passed: boolean;
}

interface AuditEntry {
  id: string;
  action: string;
  outcome: string;
  actorRole: string | null;
  reasonCode: string | null;
  timestamp: string;
}

export default function TrusteeExamDetailPage() {
  const params = useParams<{ id: string }>();
  const examId = params.id;

  const [exam, setExam] = useState<ExamDetailResponse | null>(null);
  const [readiness, setReadiness] = useState<ReadinessResponse | null>(null);
  const [iHaveApproved, setIHaveApproved] = useState(false);
  const [fairness, setFairness] = useState<FairnessRow[]>([]);
  const [resultsSummary, setResultsSummary] = useState<{
    enrolledCount: number;
    submittedAttempts: number;
    totalResults: number;
    publishedCount: number;
    averageScore: number | null;
  } | null>(null);
  const [audits, setAudits] = useState<AuditEntry[]>([]);
  const [incidents, setIncidents] = useState<
    Array<{ id: string; incidentType: string; severity: string; status: string; description: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [rosterCsv, setRosterCsv] = useState(
    "rollNumber,fullName,centreCode,seatNumber\nGP-2026-0001,Ananya Sharma,CTR-001,1\nGP-2026-0002,Rohan Verma,CTR-002,1"
  );
  const [rosterItems, setRosterItems] = useState<
    Array<{
      id: string;
      rollNumber: string;
      fullName: string;
      seatNumber: number | null;
      attendanceStatus: string;
      centre: { code: string; connectivityStatus: string };
      workstation: { code: string; operationalStatus: string } | null;
    }>
  >([]);
  const [issuedLookupNotes, setIssuedLookupNotes] = useState<
    Array<{ rollNumber: string; centreCode: string; seatNumber: number; resultLookupCode: string }>
  >([]);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [exRes, rdRes, fnRes, rsRes, auRes, inRes, trRes, candRes] = await Promise.all([
        fetch(`/api/v1/exams/${examId}`),
        fetch(`/api/v1/exams/${examId}/release-readiness`),
        fetch(`/api/v1/exams/${examId}/fairness`),
        fetch(`/api/v1/exams/${examId}/results`),
        fetch(`/api/v1/audit?page=1&pageSize=12`),
        fetch(`/api/v1/incidents?page=1&pageSize=10`),
        fetch(`/api/v1/trustee/overview`),
        fetch(`/api/v1/exams/${examId}/candidates?page=1&pageSize=20`),
      ]);
      if (exRes.ok) setExam(await exRes.json());
      if (rdRes.ok) setReadiness(await rdRes.json());
      if (fnRes.ok) {
        const d = await fnRes.json();
        setFairness(d.reports ?? []);
      }
      if (rsRes.ok) {
        const d = await rsRes.json();
        setResultsSummary(d.summary ?? null);
      }
      if (auRes.ok) {
        const d = await auRes.json();
        setAudits(d.items ?? []);
      }
      if (inRes.ok) {
        const d = await inRes.json();
        setIncidents(
          (d.items ?? []).filter((i: { examId?: string | null }) => !i.examId || i.examId === examId)
        );
      }
      if (trRes.ok) {
        const d = await trRes.json();
        const match = (d.exams ?? []).find((e: { id: string }) => e.id === examId);
        setIHaveApproved(Boolean(match?.iHaveApprovedCurrentCommitment));
      }
      if (candRes.ok) {
        const c = await candRes.json();
        setRosterItems(c.items ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [examId]);

  async function handleImportRoster() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${examId}/candidates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText: rosterCsv }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? "Roster import failed" });
        return;
      }
      setIssuedLookupNotes(d.issuedCredentials ?? []);
      setFeedback({
        tone: d.rejectedCount > 0 ? "error" : "success",
        message: `Imported ${d.importedCount} candidates (${d.rejectedCount} rejected).`,
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void loadAll(), 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  async function runPostAction(path: string, label: string, bodyObj: Record<string, unknown> = {}) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyObj),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? `${label} failed` });
      } else {
        setFeedback({ tone: "success", message: `${label} succeeded.` });
        await loadAll();
      }
    } finally {
      setBusy(false);
      setConfirmCancel(false);
    }
  }

  if (loading && !exam) {
    return (
      <div className="space-y-6">
        <PageHeader badge="Exam governance cockpit" title="Loading examination..." />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (!exam) {
    return (
      <EmptyState
        title="Examination not found"
        description="The requested examination identifier does not exist or could not be loaded."
      />
    );
  }

  const canCastVote =
    !iHaveApproved &&
    ["ENCRYPTED", "DISTRIBUTED"].includes(exam.status) &&
    Boolean(readiness?.commitment?.commitmentHash);

  return (
    <div className="space-y-8">
      <PageHeader
        badge={`${exam.deliveryMode} · ${exam.status}`}
        title={exam.name}
        description={exam.description ?? `Examination ID ${exam.id}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/trustee/generation?examId=${exam.id}`}
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-2 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
            >
              Generation &amp; Fairness
            </Link>
            <Link
              href={`/trustee/release?examId=${exam.id}`}
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-2 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
            >
              Distribution &amp; Release
            </Link>
            <Link
              href={`/trustee/results?examId=${exam.id}`}
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-2 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
            >
              Results &amp; Publication
            </Link>
            {!["CLOSED", "CANCELLED"].includes(exam.status) && (
              <ActionButton
                variant="danger"
                disabled={busy}
                onClick={() => setConfirmCancel(true)}
              >
                Cancel exam
              </ActionButton>
            )}
          </div>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <Panel
        title="Examination lifecycle control"
        subtitle="Operational lifecycle steps are sequential; cryptographic release still requires 3-of-5 independent trustee votes and Trusted-Time Authority verification at T."
        rightSlot={<StatusPill label={exam.status} tone={exam.status === "FAILED" || exam.status === "CANCELLED" ? "danger" : "success"} />}
      >
        <LifecycleTimeline status={exam.status} />
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#27272A] pt-4">
          {["DRAFT", "SCHEDULED", "FAILED", "GENERATED", "VALIDATED"].includes(exam.status) &&
            exam._count.examCentres < 500 && (
              <ActionButton
                variant="secondary"
                disabled={busy}
                onClick={() => runPostAction(`/api/v1/exams/${exam.id}/centres`, "Assign 500 centres")}
              >
                Assign 500 centres
              </ActionButton>
            )}
          {["DRAFT", "FAILED"].includes(exam.status) && (
            <ActionButton
              variant="secondary"
              disabled={busy}
              onClick={() => runPostAction(`/api/v1/exams/${exam.id}/schedule`, "Schedule generation")}
            >
              Schedule auto-generation
            </ActionButton>
          )}
          {["DRAFT", "SCHEDULED", "FAILED", "GENERATED", "VALIDATED"].includes(exam.status) && (
            <ActionButton
              variant="primary"
              disabled={busy}
              onClick={() => runPostAction(`/api/v1/exams/${exam.id}/generate`, "Generate 500 papers")}
            >
              Generate &amp; optimise 500 papers
            </ActionButton>
          )}
          {["GENERATED", "VALIDATED"].includes(exam.status) && (
            <ActionButton
              variant="secondary"
              disabled={busy}
              onClick={() => runPostAction(`/api/v1/exams/${exam.id}/validate`, "Independent fairness validation")}
            >
              Run independent validator
            </ActionButton>
          )}
          {exam.status === "VALIDATED" && (
            <ActionButton
              variant="primary"
              disabled={busy || !(fairness.length === 3 && fairness.every((f) => f.passed))}
              onClick={() => runPostAction(`/api/v1/exams/${exam.id}/freeze`, "Freeze & sign commitment")}
            >
              Freeze &amp; sign commitment
            </ActionButton>
          )}
          {exam.status === "FROZEN" && (
            <ActionButton
              variant="primary"
              disabled={busy}
              onClick={() => runPostAction(`/api/v1/exams/${exam.id}/encrypt`, "Encrypt 500 packages")}
            >
              Encrypt 500 packages
            </ActionButton>
          )}
          {exam.status === "ENCRYPTED" && (
            <ActionButton
              variant="primary"
              disabled={busy}
              onClick={() => runPostAction(`/api/v1/exams/${exam.id}/distribute`, "Distribute to 500 centres")}
            >
              Distribute to 500 centres
            </ActionButton>
          )}
          {canCastVote && readiness?.commitment?.commitmentHash && (
            <ActionButton
              variant="primary"
              disabled={busy}
              onClick={() =>
                runPostAction(`/api/v1/exams/${exam.id}/approvals`, "Trustee quorum approval", {
                  commitmentHash: readiness.commitment?.commitmentHash,
                })
              }
            >
              Sign &amp; approve release (my 1-of-5 vote)
            </ActionButton>
          )}
          {iHaveApproved && <StatusPill tone="success" label="YOU SIGNED THIS COMMITMENT" />}
          <ActionButton
            variant="secondary"
            disabled={busy}
            onClick={() => runPostAction(`/api/v1/exams/${exam.id}/connectivity`, "Capture connectivity snapshot")}
          >
            Snapshot centre connectivity
          </ActionButton>
          {(resultsSummary?.submittedAttempts ?? 0) > 0 && (
            <ActionButton
              variant="secondary"
              disabled={busy}
              onClick={() => runPostAction(`/api/v1/exams/${exam.id}/results/publish`, "Publish evaluated results")}
            >
              Publish results
            </ActionButton>
          )}
        </div>

        {readiness?.blockers && readiness.blockers.length > 0 && (
          <div className="mt-4 rounded-md border border-[#F59E0B]/30 bg-[#09090B] p-3.5 space-y-1.5">
            <div className="font-mono text-[11px] uppercase text-[#FCD34D]">
              Next gate prerequisites / active blockers
            </div>
            <ul className="space-y-1 text-[12px] text-[#A1A1AA] list-disc pl-4">
              {readiness.blockers.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="National Centres"
          value={`${readiness?.examCentresCount ?? exam._count.examCentres}/500`}
          hint={`Connected: ${readiness?.centreConnectivity?.ONLINE ?? 0} · Offline: ${readiness?.centreConnectivity?.OFFLINE ?? 0}`}
        />
        <MetricTile
          label="Generated & Validated"
          value={`${readiness?.generatedPapersCount ?? exam._count.papers}/500`}
          hint={`${readiness?.validatedFairnessCount ?? 0}/3 IRT levels passed (≤${exam.fairnessThreshold})`}
        />
        <MetricTile
          label="Distribution Progress"
          value={`${Object.values(readiness?.distributionCounts ?? {}).reduce((a, b) => a + b, 0)}/500`}
          hint={`Verified: ${readiness?.distributionCounts?.VERIFIED ?? 0} · Downloaded: ${readiness?.distributionCounts?.DOWNLOADED ?? 0} · Avail: ${readiness?.distributionCounts?.AVAILABLE ?? 0}`}
        />
        <MetricTile
          label="Trustee Quorum & TTA"
          value={`${readiness?.approvalCount ?? 0}/${readiness?.requiredApprovals ?? exam.requiredTrusteeApprovals} · ${readiness?.tta ? readiness.tta.status : "LOCKED"}`}
          hint={readiness?.commitmentVerification?.verified ? "Ed25519 manifest verified" : "Awaiting freeze commitment"}
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Connectivity Source"
          value={`${readiness?.connectivitySources?.HEARTBEAT ?? 0} Live / ${readiness?.connectivitySources?.SIMULATION ?? 0} Sim`}
          hint={
            readiness?.latestConnectivitySnapshot
              ? `Snapshot: ${readiness.latestConnectivitySnapshot.online} ON / ${readiness.latestConnectivitySnapshot.offline} OFF`
              : `No exam snapshot captured yet (${readiness?.connectivitySources?.NONE ?? 0} unknown)`
          }
        />
        <MetricTile
          label="Release Envelopes"
          value={`${readiness?.releasedCentresCount ?? 0}/500`}
          hint={`API: ${readiness?.releaseChannels?.ONLINE_API ?? 0} · SMS ≤200B: ${readiness?.releaseChannels?.OFFLINE_SMS_COMPACT ?? 0}`}
        />
        <MetricTile
          label="Centre Acknowledgements"
          value={readiness?.acknowledgementsCount ?? 0}
          hint="Verified unlock / print receipts"
        />
        <MetricTile
          label="Workstations & Seats"
          value={`${readiness?.centreExamStats?.registeredCandidatesCount ?? 0} / ${readiness?.centreExamStats?.totalSeats?.toLocaleString() ?? "25,000"}`}
          hint={`${readiness?.centreExamStats?.registeredWorkstationsCount?.toLocaleString() ?? "25,000"} PCs · ${readiness?.centreExamStats?.activeSessionsCount ?? 0} live · ${readiness?.centreExamStats?.pendingOfflineSyncCount ?? 0} sync pending`}
        />
      </div>

      <Panel
        title="Candidate roster & seat capacity (<= 50/centre · 25,000 seats total)"
        subtitle="Candidates authenticate directly at assigned centre workstations without permanent Clerk accounts."
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <FieldLabel htmlFor="roster-csv">Import candidate roster CSV (rollNumber,fullName,centreCode,seatNumber)</FieldLabel>
            <TextArea
              id="roster-csv"
              rows={4}
              value={rosterCsv}
              onChange={(e) => setRosterCsv(e.target.value)}
            />
            <ActionButton variant="secondary" disabled={busy} onClick={handleImportRoster}>
              Validate &amp; import candidate roster
            </ActionButton>
          </div>

          {issuedLookupNotes.length > 0 && (
            <div className="rounded border border-[#22C55E]/40 bg-[#09090B] p-3 font-mono text-[11px] space-y-1">
              <div className="text-[#86EFAC]">Issued Private Result Verification Codes (store securely — hashed in DB):</div>
              {issuedLookupNotes.map((n) => (
                <div key={n.rollNumber} className="text-[#FAFAFA]">
                  {n.rollNumber} · {n.centreCode} Seat #{n.seatNumber} · Lookup Code: {n.resultLookupCode}
                </div>
              ))}
            </div>
          )}

          {rosterItems.length > 0 && (
            <div className="divide-y divide-[#27272A] max-h-56 overflow-y-auto text-[12px]">
              {rosterItems.map((c) => (
                <div key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2 font-mono">
                  <span>
                    <strong className="text-[#FAFAFA]">{c.rollNumber}</strong> · {c.fullName} ·{" "}
                    {c.centre.code} ({c.centre.connectivityStatus}) ·{" "}
                    {c.workstation?.code ?? `Seat #${c.seatNumber ?? "—"}`}
                  </span>
                  <StatusPill
                    tone={c.attendanceStatus === "PRESENT" ? "success" : "neutral"}
                    label={`${c.attendanceStatus} · ${c.workstation?.operationalStatus ?? "AWAITING"}`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Schedule & configuration">
          <dl className="grid grid-cols-2 gap-3 text-[12px]">
            <div>
              <dt className="font-mono text-[#71717A]">RELEASE TIME (T)</dt>
              <dd className="font-mono text-[#FAFAFA] mt-0.5">{exam.releaseTime}</dd>
            </div>
            <div>
              <dt className="font-mono text-[#71717A]">WINDOW</dt>
              <dd className="font-mono text-[#FAFAFA] mt-0.5">
                {exam.startTime.slice(11, 16)}–{exam.endTime.slice(11, 16)} UTC ({exam.durationMinutes}m)
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[#71717A]">FROZEN AT</dt>
              <dd className="font-mono text-[#FAFAFA] mt-0.5">{exam.frozenAt ?? "Not frozen"}</dd>
            </div>
            <div>
              <dt className="font-mono text-[#71717A]">FAIRNESS THRESHOLD</dt>
              <dd className="font-mono text-[#FAFAFA] mt-0.5">≤ {exam.fairnessThreshold} marks</dd>
            </div>
          </dl>
        </Panel>

        <Panel
          title="IRT fairness report"
          subtitle="Evaluated across all 500 papers at θ ∈ {-1, 0, +1}"
        >
          {fairness.length === 0 ? (
            <div className="text-[13px] text-[#A1A1AA]">
              No fairness report generated yet. Trigger paper generation above.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#27272A] font-mono text-[11px] text-[#71717A]">
                    <th className="py-2 pr-3">θ</th>
                    <th className="py-2 pr-3">Min</th>
                    <th className="py-2 pr-3">Max</th>
                    <th className="py-2 pr-3">Spread</th>
                    <th className="py-2">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A]/60 font-mono">
                  {fairness.map((f) => (
                    <tr key={f.abilityLevel}>
                      <td className="py-2 pr-3">{f.abilityLevel > 0 ? `+${f.abilityLevel}` : f.abilityLevel}</td>
                      <td className="py-2 pr-3">{f.minimumExpectedScore.toFixed(4)}</td>
                      <td className="py-2 pr-3">{f.maximumExpectedScore.toFixed(4)}</td>
                      <td className="py-2 pr-3">{f.scoreSpread.toFixed(4)}</td>
                      <td className="py-2">
                        <StatusPill tone={f.passed ? "success" : "danger"} label={f.passed ? "PASS" : "FAIL"} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Panel title="Recent audit events" subtitle="Global hash-chained audit snapshot">
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {audits.map((a) => (
              <div
                key={a.id}
                className="rounded border border-[#27272A] bg-[#09090B] px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
              >
                <span className="font-mono text-[#FAFAFA]">{a.action}</span>
                <div className="flex items-center gap-2">
                  <StatusPill tone={a.outcome === "ALLOWED" ? "success" : "danger"} label={a.outcome} />
                  <span className="font-mono text-[10px] text-[#71717A]">
                    {a.timestamp.slice(11, 19)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Related security incidents (read-only)">
          {incidents.length === 0 ? (
            <div className="text-[13px] text-[#A1A1AA]">No flagged incidents for this examination.</div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="rounded border border-[#27272A] bg-[#09090B] p-3 flex items-start justify-between gap-2 text-[12px]"
                >
                  <div>
                    <div className="font-mono text-[#FAFAFA]">{inc.incidentType}</div>
                    <div className="text-[#A1A1AA] mt-0.5">{inc.description}</div>
                  </div>
                  <StatusPill tone={inc.severity === "CRITICAL" || inc.severity === "HIGH" ? "danger" : "warning"} label={inc.status} />
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <ConfirmModal
        open={confirmCancel}
        title="Cancel examination?"
        description="Cancelling stops lifecycle progression and rejects downstream release requests. Frozen or in-progress exams should not be cancelled casually."
        confirmLabel="Cancel examination"
        confirmVariant="danger"
        busy={busy}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => runPostAction(`/api/v1/exams/${exam.id}/cancel`, "Cancel examination", { reason: "Cancelled via trustee governance console" })}
      />
    </div>
  );
}
