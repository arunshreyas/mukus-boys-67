"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  EmptyState,
  FeedbackBanner,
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

interface CentreStats {
  total: number;
  online: number;
  offline: number;
  unknown: number;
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

export default function AdminOverviewPage() {
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [centreStats, setCentreStats] = useState<CentreStats | null>(null);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [requests, setRequests] = useState<RequestLogRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [exRes, csRes, incRes, reqRes, audRes] = await Promise.all([
        fetch("/api/v1/exams"),
        fetch("/api/v1/centres/stats"),
        fetch("/api/v1/incidents?page=1&pageSize=6"),
        fetch("/api/v1/request-logs?page=1&pageSize=6"),
        fetch("/api/v1/audit?page=1&pageSize=6"),
      ]);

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
    } catch {
      setError("Failed to load administrative telemetry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadOverview();
    }, 0);
    return () => clearTimeout(t);
  }, [loadOverview]);

  const scheduledCount = exams.filter((e) =>
    ["DRAFT", "SCHEDULED", "GENERATING", "GENERATED", "VALIDATED"].includes(e.status)
  ).length;
  const activeCount = exams.filter((e) =>
    ["FROZEN", "ENCRYPTED", "DISTRIBUTED", "RELEASED", "IN_PROGRESS"].includes(e.status)
  ).length;
  const openIncidentsCount = incidents.filter((i) => i.status === "OPEN").length;

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Control centre"
        title="Administrative overview"
        description="Live operational state across examination scheduling, 500-centre generation & fairness validation, encrypted distribution, trustee thresholds, and API security telemetry."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin/exams"
              className="rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B] hover:opacity-90"
            >
              Schedule examination
            </Link>
            <Link
              href="/admin/release"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-[13px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
            >
              Release readiness
            </Link>
          </div>
        }
      />

      {error && <FeedbackBanner tone="error" message={error} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Scheduled & Pre-Freeze"
          value={loading ? "—" : scheduledCount}
          hint={`${exams.length} total examinations`}
        />
        <MetricTile
          label="Active & Released"
          value={loading ? "—" : activeCount}
          hint="Frozen through released"
        />
        <MetricTile
          label="Centres Status"
          value={centreStats ? centreStats.total : "—"}
          hint={
            centreStats
              ? `${centreStats.online} online · ${centreStats.offline} offline`
              : "Loading telemetry"
          }
        />
        <MetricTile
          label="Open Incidents"
          value={loading ? "—" : openIncidentsCount}
          hint={`${requests.length} recent API requests`}
        />
      </div>

      <Panel
        title="Examination pipeline & trustee progress"
        subtitle="Real backend counts for generated papers, encrypted packages, distribution, and 3-of-5 trustee approvals."
        rightSlot={
          <Link
            href="/admin/exams"
            className="font-mono text-[12px] text-[#A1A1AA] hover:text-[#FAFAFA]"
          >
            Manage all &rarr;
          </Link>
        }
      >
        {exams.length === 0 ? (
          <EmptyState
            title="No examinations created yet"
            description="Create and schedule a new examination cycle in Examinations."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#27272A] font-mono text-[11px] uppercase text-[#71717A]">
                  <th className="py-2.5 pr-4">Examination</th>
                  <th className="py-2.5 pr-4">Lifecycle</th>
                  <th className="py-2.5 pr-4">Papers</th>
                  <th className="py-2.5 pr-4">Packages</th>
                  <th className="py-2.5 pr-4">Approvals</th>
                  <th className="py-2.5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {exams.slice(0, 8).map((ex) => {
                  const approvals = ex._count?.releaseApprovals ?? 0;
                  const reqApp = ex.requiredTrusteeApprovals;
                  return (
                    <tr key={ex.id}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-[#FAFAFA]">{ex.name}</div>
                        <div className="font-mono text-[11px] text-[#71717A]">
                          {ex.deliveryMode} · Release {ex.releaseTime.slice(0, 16).replace("T", " ")} UTC
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <StatusPill
                          tone={
                            ["FROZEN", "ENCRYPTED", "DISTRIBUTED", "RELEASED"].includes(ex.status)
                              ? "success"
                              : ex.status === "FAILED" || ex.status === "CANCELLED"
                              ? "danger"
                              : "neutral"
                          }
                          label={ex.status}
                        />
                      </td>
                      <td className="py-3 pr-4 font-mono text-[12px] text-[#A1A1AA]">
                        {ex._count?.papers ?? 0} / 500
                      </td>
                      <td className="py-3 pr-4 font-mono text-[12px] text-[#A1A1AA]">
                        {ex._count?.encryptedPackages ?? 0} / 500
                      </td>
                      <td className="py-3 pr-4 font-mono text-[12px] text-[#FAFAFA]">
                        {approvals} / {reqApp}
                      </td>
                      <td className="py-3 text-right space-x-3 font-mono text-[12px]">
                        <Link
                          href={`/admin/generation?examId=${ex.id}`}
                          className="text-[#A1A1AA] hover:text-[#FAFAFA]"
                        >
                          Generation
                        </Link>
                        <Link
                          href={`/admin/release?examId=${ex.id}`}
                          className="text-[#FAFAFA] hover:underline"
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel
          title="Recent API requests"
          rightSlot={
            <Link href="/admin/request-logs" className="font-mono text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA]">
              View all &rarr;
            </Link>
          }
        >
          {requests.length === 0 ? (
            <EmptyState title="No API requests recorded" description="API traffic telemetry appears here." />
          ) : (
            <div className="space-y-2">
              {requests.map((r) => (
                <div
                  key={r.id}
                  className="rounded border border-[#27272A] bg-[#09090B] px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[#FAFAFA] truncate">
                      {r.method} {r.endpoint}
                    </div>
                    <div className="font-mono text-[11px] text-[#71717A]">
                      {r.statusCode} · {r.durationMs}ms · {r.actorRole ?? "ANON"}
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
          title="Recent audit events"
          rightSlot={
            <Link href="/admin/audit-logs" className="font-mono text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA]">
              View chain &rarr;
            </Link>
          }
        >
          {auditLogs.length === 0 ? (
            <EmptyState title="No audit events" description="Domain decisions appear here." />
          ) : (
            <div className="space-y-2">
              {auditLogs.map((a) => (
                <div
                  key={a.id}
                  className="rounded border border-[#27272A] bg-[#09090B] px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[#FAFAFA] truncate">{a.action}</div>
                    <div className="font-mono text-[11px] text-[#71717A]">
                      {a.resourceType} · {a.actorRole ?? "SYSTEM"}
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
            <Link href="/admin/incidents" className="font-mono text-[11px] text-[#A1A1AA] hover:text-[#FAFAFA]">
              Triage &rarr;
            </Link>
          }
        >
          {incidents.length === 0 ? (
            <EmptyState title="No incidents flagged" description="Anomalies and denials appear here." />
          ) : (
            <div className="space-y-2">
              {incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="rounded border border-[#27272A] bg-[#09090B] px-3 py-2 space-y-1 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#FAFAFA] truncate">{inc.incidentType}</span>
                    <StatusPill
                      tone={inc.severity === "CRITICAL" || inc.severity === "HIGH" ? "danger" : "warning"}
                      label={inc.severity}
                    />
                  </div>
                  <div className="text-[11px] text-[#A1A1AA] line-clamp-2">
                    {inc.description}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
