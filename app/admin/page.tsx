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
  TextInput,
} from "@/components/ui/Primitives";

interface ExamRow {
  id: string;
  name: string;
  deliveryMode: string;
  status: string;
  releaseTime: string;
  startTime: string;
  endTime: string;
  questionCount: number;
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
  examId: string | null;
  description: string;
  detectedAt: string;
}

interface AuditRow {
  id: string;
  action: string;
  resourceType: string;
  outcome: string;
  reasonCode: string | null;
  entryHash: string;
  timestamp: string;
}

const ADMIN_NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/question-bank", label: "Question Bank" },
  { href: "/portal", label: "Portal Switcher" },
] as const;

export default function AdminPortalPage() {
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [centreStats, setCentreStats] = useState<CentreStats | null>(null);
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "info";
    message: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newMode, setNewMode] = useState<"PHYSICAL" | "DIGITAL">("PHYSICAL");

  const loadAll = useCallback(async () => {
    try {
      const [exRes, csRes, incRes, audRes] = await Promise.all([
        fetch("/api/v1/exams?page=1&pageSize=20"),
        fetch("/api/v1/centres/stats"),
        fetch("/api/v1/incidents?page=1&pageSize=10"),
        fetch("/api/v1/audit?page=1&pageSize=12"),
      ]);
      if (exRes.ok) {
        const d = await exRes.json();
        setExams(d.items ?? d.exams ?? []);
      }
      if (csRes.ok) {
        const d = await csRes.json();
        setCentreStats(d.stats ?? d);
      }
      if (incRes.ok) {
        const d = await incRes.json();
        setIncidents(d.items ?? []);
      }
      if (audRes.ok) {
        const d = await audRes.json();
        setAuditLogs(d.items ?? []);
      }
    } catch {
      setFeedback({ tone: "error", message: "Failed to load admin telemetry." });
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const now = Date.now();
    const payload = {
      name: newName.trim() || `Secured Cycle (${new Date().toISOString().slice(0, 10)})`,
      deliveryMode: newMode,
      releaseTime: new Date(now + 4 * 3600 * 1000).toISOString(),
      startTime: new Date(now + 4.5 * 3600 * 1000).toISOString(),
      endTime: new Date(now + 7.5 * 3600 * 1000).toISOString(),
      durationMinutes: 180,
    };
    const res = await fetch("/api/v1/exams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({
        tone: "error",
        message: data?.error?.message ?? "Failed to create examination",
      });
      return;
    }
    setNewName("");
    setFeedback({ tone: "success", message: `Created exam ${data?.exam?.id ?? ""}` });
    loadAll();
  }

  async function runExamAction(
    examId: string,
    endpoint: string,
    label: string
  ) {
    setBusyId(`${examId}:${endpoint}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${examId}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          tone: "error",
          message: `${label} failed: ${data?.error?.message ?? res.status}`,
        });
      } else {
        setFeedback({ tone: "success", message: `${label} completed.` });
        await loadAll();
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <PortalShell roleLabel="ADMIN" navItems={ADMIN_NAV}>
      <div className="space-y-8">
        <PageHeader
          badge="Institutional governance"
          title="Examination operations & lifecycle"
          description="Schedule examination cycles, monitor 500-centre generation and fairness verification, oversee encrypted distribution, and audit security incidents."
        />

        {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <MetricTile
            label="Examinations"
            value={exams.length}
            hint="Configured cycles"
          />
          <MetricTile
            label="Registered Centres"
            value={centreStats?.total ?? 500}
            hint={
              centreStats
                ? `${centreStats.online} online / ${centreStats.offline} offline`
                : "Telemetry"
            }
          />
          <MetricTile
            label="Security Incidents"
            value={incidents.length}
            hint="Recent flagged events"
          />
          <MetricTile
            label="Audit Trail"
            value={auditLogs.length}
            hint="Latest hash-chained entries"
          />
        </div>

        <Panel
          title="Create & schedule examination"
          subtitle="Defaults to a +4h release window so pre-generation and 500-centre encrypted distribution complete ahead of time."
        >
          <form
            onSubmit={handleCreateExam}
            className="grid grid-cols-1 md:grid-cols-[1fr_200px_auto] gap-3 items-end"
          >
            <div>
              <FieldLabel htmlFor="exam-name">Examination name</FieldLabel>
              <TextInput
                id="exam-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="National Assessment Cycle 2026"
              />
            </div>
            <div>
              <FieldLabel htmlFor="exam-mode">Delivery mode</FieldLabel>
              <SelectInput
                id="exam-mode"
                value={newMode}
                onChange={(e) =>
                  setNewMode(e.target.value as "PHYSICAL" | "DIGITAL")
                }
              >
                <option value="PHYSICAL">PHYSICAL</option>
                <option value="DIGITAL">DIGITAL</option>
              </SelectInput>
            </div>
            <ActionButton type="submit" variant="primary">
              Create examination
            </ActionButton>
          </form>
        </Panel>

        <Panel
          title="Examination lifecycle matrix"
          subtitle="State transitions strictly enforce generation, independent IRT fairness validation, Ed25519 freezing, and Phase 3 encryption."
        >
          {exams.length === 0 ? (
            <EmptyState
              title="No examinations configured"
              description="Create an examination above or sign in as an active administrator."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-[#27272A] text-[#71717A] font-mono text-[11px] uppercase">
                    <th className="py-2.5 pr-4">Examination</th>
                    <th className="py-2.5 pr-4">Mode</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Release (UTC)</th>
                    <th className="py-2.5 text-right">Workflow actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A]">
                  {exams.map((ex) => (
                    <tr key={ex.id}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-[#FAFAFA]">{ex.name}</div>
                        <div className="font-mono text-[11px] text-[#71717A]">{ex.id}</div>
                      </td>
                      <td className="py-3 pr-4 font-mono text-[12px] text-[#A1A1AA]">
                        {ex.deliveryMode}
                      </td>
                      <td className="py-3 pr-4">
                        <StatusPill
                          tone={
                            ex.status === "RELEASED" || ex.status === "FROZEN"
                              ? "success"
                              : ex.status === "FAILED" || ex.status === "CANCELLED"
                              ? "danger"
                              : "neutral"
                          }
                          label={ex.status}
                        />
                      </td>
                      <td className="py-3 pr-4 font-mono text-[12px] text-[#A1A1AA]">
                        {ex.releaseTime.slice(0, 16).replace("T", " ")}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {(ex.status === "DRAFT" || ex.status === "SCHEDULED") && (
                            <ActionButton
                              variant="secondary"
                              disabled={busyId !== null}
                              onClick={() => runExamAction(ex.id, "generate", "Generate 500 papers")}
                              className="px-2.5 py-1 text-[12px]"
                            >
                              Generate
                            </ActionButton>
                          )}
                          {ex.status === "GENERATED" && (
                            <ActionButton
                              variant="secondary"
                              disabled={busyId !== null}
                              onClick={() => runExamAction(ex.id, "validate", "Validate fairness")}
                              className="px-2.5 py-1 text-[12px]"
                            >
                              Validate
                            </ActionButton>
                          )}
                          {ex.status === "VALIDATED" && (
                            <ActionButton
                              variant="secondary"
                              disabled={busyId !== null}
                              onClick={() => runExamAction(ex.id, "freeze", "Freeze & sign")}
                              className="px-2.5 py-1 text-[12px]"
                            >
                              Freeze
                            </ActionButton>
                          )}
                          {ex.status === "FROZEN" && (
                            <ActionButton
                              variant="secondary"
                              disabled={busyId !== null}
                              onClick={() => runExamAction(ex.id, "encrypt", "Encrypt 500 papers")}
                              className="px-2.5 py-1 text-[12px]"
                            >
                              Encrypt
                            </ActionButton>
                          )}
                          {ex.status === "ENCRYPTED" && (
                            <ActionButton
                              variant="secondary"
                              disabled={busyId !== null}
                              onClick={() => runExamAction(ex.id, "distribute", "Distribute")}
                              className="px-2.5 py-1 text-[12px]"
                            >
                              Distribute
                            </ActionButton>
                          )}
                          {(ex.status === "RELEASED" || ex.status === "IN_PROGRESS" || ex.status === "CLOSED") && (
                            <ActionButton
                              variant="primary"
                              disabled={busyId !== null}
                              onClick={() => runExamAction(ex.id, "results/publish", "Publish results")}
                              className="px-2.5 py-1 text-[12px]"
                            >
                              Publish results
                            </ActionButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel
            title="Security incidents"
            subtitle="Premature release denials, invalid packages, and commitment anomalies."
          >
            {incidents.length === 0 ? (
              <EmptyState
                title="No incidents logged"
                description="Security events requiring review will appear here."
              />
            ) : (
              <div className="space-y-2.5">
                {incidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="rounded-md border border-[#27272A] bg-[#09090B] p-3 flex flex-col gap-1.5"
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
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="Hash-chained audit log"
            subtitle="Append-only operational decisions without secrets or plaintext content."
          >
            {auditLogs.length === 0 ? (
              <EmptyState
                title="No audit events loaded"
                description="Sign in as ADMIN or trigger an operation to view entries."
              />
            ) : (
              <div className="space-y-2">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 flex items-center justify-between gap-3 text-[12px]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[#FAFAFA] truncate">{log.action}</div>
                      <div className="font-mono text-[11px] text-[#71717A] truncate">
                        {log.resourceType} · {log.entryHash.slice(0, 14)}…
                      </div>
                    </div>
                    <StatusPill
                      tone={log.outcome === "ALLOWED" ? "success" : "danger"}
                      label={log.outcome}
                    />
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
