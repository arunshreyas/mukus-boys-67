"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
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
  TextInput,
} from "@/components/ui/Primitives";

interface IncidentRow {
  id: string;
  incidentType: string;
  severity: string;
  status: string;
  examId: string | null;
  centreId: string | null;
  actorId: string | null;
  description: string;
  detectedAt: string;
  resolution: string | null;
}

export default function InvestigatorIncidentsPage() {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [leakCount, setLeakCount] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: "1", pageSize: "50" });
      if (statusFilter) qs.set("status", statusFilter);
      if (severityFilter) qs.set("severity", severityFilter);

      const [incRes, lkRes] = await Promise.all([
        fetch(`/api/v1/incidents?${qs.toString()}`),
        fetch("/api/v1/leaks"),
      ]);
      if (incRes.ok) {
        const d = await incRes.json();
        setIncidents(d.items ?? []);
      }
      if (lkRes.ok) {
        const d = await lkRes.json();
        setLeakCount((d.cases ?? []).length);
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter]);

  useEffect(() => {
    const t = setTimeout(() => void loadQueue(), 0);
    return () => clearTimeout(t);
  }, [loadQueue]);

  async function quickStatus(
    id: string,
    status: "INVESTIGATING" | "RESOLVED" | "DISMISSED"
  ) {
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/incidents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          resolution: `Investigator triage action marked ${status}.`,
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          tone: "error",
          message: d?.error?.message ?? "Failed to update incident status",
        });
      } else {
        setFeedback({
          tone: "success",
          message: `Incident ${id} updated to ${status}.`,
        });
        await loadQueue();
      }
    } finally {
      setBusyId(null);
    }
  }

  const filtered = incidents.filter((inc) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      inc.id.toLowerCase().includes(q) ||
      inc.incidentType.toLowerCase().includes(q) ||
      inc.description.toLowerCase().includes(q) ||
      (inc.examId ?? "").toLowerCase().includes(q)
    );
  });

  const openCount = incidents.filter((i) => i.status === "OPEN").length;
  const investigatingCount = incidents.filter((i) => i.status === "INVESTIGATING").length;
  const highCritCount = incidents.filter(
    (i) => i.severity === "HIGH" || i.severity === "CRITICAL"
  ).length;

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Human-in-the-loop review"
        title="Security incident queue"
        description="Triage cryptographic anomalies, premature release denials, and verification alerts. Automated enforcement and accusation are strictly disabled."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/investigator/leaks"
              className="rounded-md bg-[#FAFAFA] px-3.5 py-2 text-[13px] font-medium text-[#09090B]"
            >
              Open leak attribution engine
            </Link>
            <Link
              href="/investigator/logs"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[13px] font-medium text-[#FAFAFA]"
            >
              Forensic logs
            </Link>
          </div>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile label="Open Incidents" value={openCount} hint="Awaiting triage" />
        <MetricTile label="Investigating" value={investigatingCount} hint="Active forensics" />
        <MetricTile label="High / Critical" value={highCritCount} hint="Priority alerts" />
        <MetricTile label="Leak Cases" value={leakCount} hint="Saved hypotheses" />
      </div>

      <Panel
        title="Filter security incidents"
        subtitle="Inspect audit events, request metadata, and record human investigation notes per incident."
      >
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="inc-search">Search ID, category, or description</FieldLabel>
            <TextInput
              id="inc-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter incidents..."
            />
          </div>
          <div>
            <FieldLabel htmlFor="inc-status">Status</FieldLabel>
            <SelectInput
              id="inc-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="OPEN">OPEN</option>
              <option value="INVESTIGATING">INVESTIGATING</option>
              <option value="RESOLVED">RESOLVED</option>
              <option value="DISMISSED">DISMISSED</option>
            </SelectInput>
          </div>
          <div>
            <FieldLabel htmlFor="inc-sev">Severity</FieldLabel>
            <SelectInput
              id="inc-sev"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
            >
              <option value="">All severities</option>
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="CRITICAL">CRITICAL</option>
            </SelectInput>
          </div>
        </div>
      </Panel>

      <Panel title={`Incidents (${filtered.length})`}>
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No matching incidents"
            description="Security anomalies such as invalid trustee signatures, tampered commitments, or cross-centre blocks appear here."
          />
        ) : (
          <div className="space-y-3">
            {filtered.map((inc) => (
              <div
                key={inc.id}
                className="rounded-lg border border-[#27272A] bg-[#09090B] p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill
                      tone={
                        inc.severity === "CRITICAL" || inc.severity === "HIGH"
                          ? "danger"
                          : inc.severity === "MEDIUM"
                          ? "warning"
                          : "neutral"
                      }
                      label={`${inc.severity} · ${inc.status}`}
                    />
                    <span className="font-mono text-[12px] font-medium text-[#FAFAFA]">
                      {inc.incidentType}
                    </span>
                    <span className="font-mono text-[11px] text-[#71717A]">{inc.id}</span>
                  </div>
                  <p className="text-[13px] text-[#A1A1AA]">{inc.description}</p>
                  <div className="font-mono text-[11px] text-[#71717A] flex flex-wrap gap-3">
                    <span>Detected {inc.detectedAt.slice(0, 19).replace("T", " ")} UTC</span>
                    {inc.examId && <span>Exam {inc.examId}</span>}
                    {inc.centreId && <span>Centre {inc.centreId}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    href={`/investigator/incidents/${inc.id}`}
                    className="rounded-md bg-[#FAFAFA] px-3 py-1.5 text-[12px] font-medium text-[#09090B]"
                  >
                    Inspect &amp; timeline
                  </Link>
                  {inc.status !== "INVESTIGATING" && (
                    <ActionButton
                      variant="secondary"
                      disabled={busyId === inc.id}
                      onClick={() => quickStatus(inc.id, "INVESTIGATING")}
                      className="px-2.5 py-1.5 text-[12px]"
                    >
                      Investigate
                    </ActionButton>
                  )}
                  {inc.status !== "RESOLVED" && (
                    <ActionButton
                      variant="secondary"
                      disabled={busyId === inc.id}
                      onClick={() => quickStatus(inc.id, "RESOLVED")}
                      className="px-2.5 py-1.5 text-[12px]"
                    >
                      Resolve
                    </ActionButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
