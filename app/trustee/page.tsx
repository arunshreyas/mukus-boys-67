"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/ui/Primitives";

interface ExamRow {
  id: string;
  name: string;
  deliveryMode: string;
  status: string;
  releaseTime: string;
  startTime: string;
  requiredTrusteeApprovals: number;
  _count?: {
    papers: number;
    examCentres: number;
    encryptedPackages: number;
    paperDistributions: number;
    releaseApprovals: number;
  };
}

interface TrusteeExam {
  id: string;
  name: string;
  status: string;
  releaseTime: string;
  approvalCount: number;
  requiredApprovals: number;
  thresholdReached: boolean;
  iHaveApprovedCurrentCommitment: boolean;
  assignmentCommitment: { commitmentHash: string } | null;
}

interface CentreStats {
  total: number;
  online: number;
  offline: number;
  unknown: number;
  bySource?: {
    HEARTBEAT: number;
    SIMULATION: number;
    NONE: number;
  };
}

interface InfrastructureSummary {
  totalCentres: number;
  seatsPerCentre: number;
  totalSeats: number;
  registeredWorkstations: number;
  registeredCandidates: number;
  activeSessions: number;
  submittedAttempts: number;
  pendingOfflineSyncCentres: number;
  evaluatedResults: number;
  publishedResults: number;
}

interface IncidentRow {
  id: string;
  incidentType: string;
  severity: string;
  status: string;
  description: string;
  detectedAt: string;
}

interface RequestLogRow {
  id: string;
  method: string;
  endpoint: string;
  statusCode: number;
  durationMs: number;
  outcome: string;
  actorRole: string | null;
  timestamp: string;
}

interface AuditRow {
  id: string;
  action: string;
  resourceType: string;
  outcome: string;
  actorRole: string | null;
  timestamp: string;
}

export default function ConsolidatedTrusteeDashboardPage() {
  const [trusteeName, setTrusteeName] = useState<string>("");
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [governanceExams, setGovernanceExams] = useState<TrusteeExam[]>([]);
  const [centreStats, setCentreStats] = useState<CentreStats | null>(null);
  const [infrastructure, setInfrastructure] = useState<InfrastructureSummary | null>(null);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [requests, setRequests] = useState<RequestLogRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [trRes, exRes, csRes, incRes, reqRes, audRes] = await Promise.all([
        fetch("/api/v1/trustee/overview"),
        fetch("/api/v1/exams"),
        fetch("/api/v1/centres/stats"),
        fetch("/api/v1/incidents?page=1&pageSize=6"),
        fetch("/api/v1/request-logs?page=1&pageSize=6"),
        fetch("/api/v1/audit?page=1&pageSize=6"),
      ]);

      if (trRes.ok) {
        const d = await trRes.json();
        setTrusteeName(d.trustee?.name ?? "");
        setGovernanceExams(d.exams ?? []);
        setInfrastructure(d.infrastructure ?? null);
      }
      if (exRes.ok) {
        const d = await exRes.json();
        setExams(d.items ?? []);
      }
      if (csRes.ok) {
        const d = await csRes.json();
        setCentreStats(d.stats ?? d);
      }
      if (incRes.ok) {
        const d = await incRes.json();
        setIncidents(d.items ?? []);
      }
      if (reqRes.ok) {
        const d = await reqRes.json();
        setRequests(d.items ?? []);
      }
      if (audRes.ok) {
        const d = await audRes.json();
        setAuditLogs(d.items ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadDashboard(), 0);
    return () => clearTimeout(t);
  }, [loadDashboard]);

  async function handleQuickApprove(exam: TrusteeExam) {
    if (!exam.assignmentCommitment?.commitmentHash) return;
    setBusyId(exam.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${exam.id}/approvals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commitmentHash: exam.assignmentCommitment.commitmentHash }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? "Approval failed" });
      } else {
        setFeedback({
          tone: "success",
          message: `Signed approval recorded (${d.totalValidApprovals}/${d.requiredApprovals}). Release remains gated by Trusted-Time Authority at T.`,
        });
        await loadDashboard();
      }
    } finally {
      setBusyId(null);
    }
  }

  const pendingMyApproval = governanceExams.filter(
    (e) =>
      e.assignmentCommitment !== null &&
      !e.iHaveApprovedCurrentCommitment &&
      ["ENCRYPTED", "DISTRIBUTED"].includes(e.status)
  );
  const activeCount = exams.filter((e) =>
    ["GENERATING", "GENERATED", "VALIDATING", "VALIDATED", "FROZEN", "ENCRYPTED", "DISTRIBUTED", "RELEASED", "IN_PROGRESS"].includes(e.status)
  ).length;
  const openIncidents = incidents.filter((i) => i.status === "OPEN" || i.status === "INVESTIGATING").length;

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Five-Trustee Governance Control Centre"
        title={trusteeName ? `Governance console · ${trusteeName}` : "Trustee governance console"}
        description="Individual trustees manage scheduling, generation, distribution, and monitoring; release still enforces 3-of-5 independent trustee approvals plus the Trusted-Time Authority."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/trustee/exams"
              className="rounded-md bg-[#FAFAFA] px-3.5 py-2 text-[13px] font-medium text-[#09090B] hover:opacity-90"
            >
              Schedule examination
            </Link>
            <Link
              href="/trustee/approvals"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[13px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
            >
              Pending approvals ({pendingMyApproval.length})
            </Link>
            <Link
              href="/trustee/release"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[13px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
            >
              Distribution
            </Link>
          </div>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      {pendingMyApproval.length > 0 && (
        <Panel
          title={`Pending your independent approval (${pendingMyApproval.length})`}
          subtitle="Cryptographic quorum action: release requires at least 3 distinct trustees and Trusted-Time Authority clearance at T."
          className="border-[#F59E0B]/40"
        >
          <div className="space-y-3">
            {pendingMyApproval.map((ex) => (
              <div
                key={ex.id}
                className="rounded-md border border-[#27272A] bg-[#09090B] p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="text-[14px] font-semibold text-[#FAFAFA]">{ex.name}</div>
                  <div className="font-mono text-[11px] text-[#A1A1AA]">
                    Quorum {ex.approvalCount}/{ex.requiredApprovals} · Commitment {ex.assignmentCommitment?.commitmentHash.slice(0, 16)}… · State {ex.status}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/trustee/commitments?examId=${ex.id}`}
                    className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA]"
                  >
                    Verify
                  </Link>
                  <ActionButton
                    variant="primary"
                    disabled={busyId === ex.id}
                    onClick={() => void handleQuickApprove(ex)}
                  >
                    Sign &amp; approve
                  </ActionButton>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Registered Workstations"
              value={`${infrastructure?.registeredWorkstations?.toLocaleString() ?? "25,000"}`}
              hint={`${infrastructure?.totalCentres ?? 500} centres × ${infrastructure?.seatsPerCentre ?? 50} seats = ${infrastructure?.totalSeats?.toLocaleString() ?? "25,000"} capacity`}
            />
            <MetricTile
              label="Registered Centres"
              value={centreStats?.total ?? 500}
              hint={
                centreStats
                  ? `${centreStats.online} connected · ${centreStats.offline} disconnected${
                      centreStats.bySource
                        ? ` (${centreStats.bySource.HEARTBEAT} live / ${centreStats.bySource.SIMULATION} sim)`
                        : ""
                    }`
                  : "500 provisioned centres"
              }
            />
            <MetricTile
              label="Roster & Live Sessions"
              value={`${infrastructure?.registeredCandidates ?? 0} / ${infrastructure?.activeSessions ?? 0}`}
              hint={`${infrastructure?.submittedAttempts ?? 0} submitted · ${infrastructure?.pendingOfflineSyncCentres ?? 0} offline sync pending`}
            />
            <MetricTile
              label="Quorum & Incidents"
              value={`${pendingMyApproval.length} pending · ${openIncidents} alerts`}
              hint={`${activeCount} active exams · ${infrastructure?.publishedResults ?? 0}/${infrastructure?.evaluatedResults ?? 0} results published`}
            />
          </div>

          <Panel
            title="Examination lifecycle & operational status"
            subtitle="Manage generation, fairness validation, commitments, encryption, distribution, and quorum from any examination cockpit."
            rightSlot={
              <Link
                href="/trustee/exams"
                className="font-mono text-[12px] text-[#A1A1AA] hover:text-[#FAFAFA]"
              >
                View all examinations →
              </Link>
            }
          >
            {exams.length === 0 ? (
              <EmptyState
                title="No examinations scheduled"
                description="Schedule an examination to initiate paper generation across 500 centres."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[#27272A] font-mono text-[11px] uppercase text-[#71717A]">
                      <th className="py-2.5 pr-4">Examination</th>
                      <th className="py-2.5 pr-4">Mode</th>
                      <th className="py-2.5 pr-4">State</th>
                      <th className="py-2.5 pr-4">Papers</th>
                      <th className="py-2.5 pr-4">Packages</th>
                      <th className="py-2.5 pr-4">Quorum</th>
                      <th className="py-2.5 text-right">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272A]">
                    {exams.slice(0, 8).map((ex) => {
                      const approvals = ex._count?.releaseApprovals ?? 0;
                      return (
                        <tr key={ex.id} className="hover:bg-[#18181B]/40">
                          <td className="py-3 pr-4">
                            <Link
                              href={`/trustee/exams/${ex.id}`}
                              className="font-medium text-[#FAFAFA] hover:underline"
                            >
                              {ex.name}
                            </Link>
                            <div className="font-mono text-[11px] text-[#71717A]">
                              Release {new Date(ex.releaseTime).toLocaleString()}
                            </div>
                          </td>
                          <td className="py-3 pr-4 font-mono text-[12px] text-[#A1A1AA]">
                            {ex.deliveryMode}
                          </td>
                          <td className="py-3 pr-4">
                            <StatusPill
                              tone={
                                ex.status === "FAILED" || ex.status === "CANCELLED"
                                  ? "danger"
                                  : ["VALIDATED", "FROZEN", "ENCRYPTED", "DISTRIBUTED", "RELEASED", "CLOSED"].includes(ex.status)
                                  ? "success"
                                  : "warning"
                              }
                              label={ex.status}
                            />
                          </td>
                          <td className="py-3 pr-4 font-mono text-[12px] text-[#FAFAFA]">
                            {ex._count?.papers ?? 0}/500
                          </td>
                          <td className="py-3 pr-4 font-mono text-[12px] text-[#FAFAFA]">
                            {ex._count?.encryptedPackages ?? 0}/500
                          </td>
                          <td className="py-3 pr-4 font-mono text-[12px]">
                            <StatusPill
                              tone={approvals >= ex.requiredTrusteeApprovals ? "success" : "neutral"}
                              label={`${approvals}/${ex.requiredTrusteeApprovals}`}
                            />
                          </td>
                          <td className="py-3 text-right space-x-2">
                            <Link
                              href={`/trustee/exams/${ex.id}`}
                              className="rounded border border-[#27272A] bg-[#18181B] px-2.5 py-1 font-mono text-[11px] text-[#FAFAFA] hover:bg-[#1F1F23]"
                            >
                              Cockpit
                            </Link>
                            <Link
                              href={`/trustee/release?examId=${ex.id}`}
                              className="rounded border border-[#27272A] bg-[#18181B] px-2.5 py-1 font-mono text-[11px] text-[#FAFAFA] hover:bg-[#1F1F23]"
                            >
                              Release
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            <Panel
              title="Recent API traffic"
              rightSlot={
                <Link href="/trustee/request-logs" className="font-mono text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA]">
                  All logs →
                </Link>
              }
            >
              {requests.length === 0 ? (
                <EmptyState title="No API traffic yet" description="API telemetry appears as operations run." />
              ) : (
                <div className="divide-y divide-[#27272A]">
                  {requests.map((r) => (
                    <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-[12px]">
                      <div className="min-w-0">
                        <div className="font-mono text-[#FAFAFA] truncate">
                          {r.method} {r.endpoint}
                        </div>
                        <div className="font-mono text-[11px] text-[#71717A]">
                          {r.actorRole ?? "ANON"} · {r.durationMs}ms
                        </div>
                      </div>
                      <StatusPill
                        tone={r.statusCode < 400 ? "success" : "danger"}
                        label={String(r.statusCode)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel
              title="Recent audit trail"
              rightSlot={
                <Link href="/trustee/audit-logs" className="font-mono text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA]">
                  Inspect chain →
                </Link>
              }
            >
              {auditLogs.length === 0 ? (
                <EmptyState title="No audit events" description="Security events appear here." />
              ) : (
                <div className="divide-y divide-[#27272A]">
                  {auditLogs.map((a) => (
                    <div key={a.id} className="py-2.5 flex items-center justify-between gap-2 text-[12px]">
                      <div className="min-w-0">
                        <div className="font-mono text-[#FAFAFA] truncate">{a.action}</div>
                        <div className="font-mono text-[11px] text-[#71717A]">
                          {a.actorRole ?? "SYSTEM"} · {a.timestamp.slice(11, 19)} UTC
                        </div>
                      </div>
                      <StatusPill
                        tone={a.outcome === "ALLOWED" ? "success" : "danger"}
                        label={a.outcome}
                      />
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel
              title="Security incidents"
              rightSlot={
                <Link href="/trustee/incidents" className="font-mono text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA]">
                  Monitor →
                </Link>
              }
            >
              {incidents.length === 0 ? (
                <EmptyState title="No incidents flagged" description="Anomalies and denials appear here." />
              ) : (
                <div className="divide-y divide-[#27272A]">
                  {incidents.map((inc) => (
                    <div key={inc.id} className="py-2.5 space-y-1 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[#FAFAFA] truncate">{inc.incidentType}</span>
                        <StatusPill
                          tone={inc.severity === "CRITICAL" || inc.severity === "HIGH" ? "danger" : "warning"}
                          label={inc.severity}
                        />
                      </div>
                      <p className="text-[11px] text-[#A1A1AA] line-clamp-2">{inc.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
