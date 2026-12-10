"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
  TextArea,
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

export default function AdminIncidentsPage() {
  const [items, setItems] = useState<IncidentRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [selected, setSelected] = useState<IncidentRow | null>(null);
  const [resolutionText, setResolutionText] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const loadIncidents = useCallback(async () => {
    const params = new URLSearchParams({ page: "1", pageSize: "30" });
    if (statusFilter) params.set("status", statusFilter);
    if (severityFilter) params.set("severity", severityFilter);
    const res = await fetch(`/api/v1/incidents?${params.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setItems(d.items ?? []);
    }
  }, [statusFilter, severityFilter]);

  useEffect(() => {
    const t = setTimeout(() => void loadIncidents(), 0);
    return () => clearTimeout(t);
  }, [loadIncidents]);

  async function handleUpdate(status: "INVESTIGATING" | "RESOLVED" | "DISMISSED") {
    if (!selected) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/incidents/${selected.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        resolution: resolutionText.trim() || `Marked ${status} by administrator`,
      }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Update failed" });
    } else {
      setFeedback({ tone: "success", message: `Incident updated to ${status}.` });
      setResolutionText("");
      setSelected(d.incident);
      loadIncidents();
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Security monitoring"
        title="Security incidents & review"
        description="Triage real backend-detected security anomalies: premature release blocks, invalid trustee approvals, commitment mismatches, and package integrity failures."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <Panel title="Filter incidents">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg">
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
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </SelectInput>
          </div>
        </div>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-4 items-start">
        <Panel title={`Incidents (${items.length})`}>
          {items.length === 0 ? (
            <EmptyState
              title="No security incidents"
              description="Security policy violations recorded by backend guards will appear here."
            />
          ) : (
            <div className="divide-y divide-[#27272A]">
              {items.map((inc) => (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => setSelected(inc)}
                  className="w-full text-left py-3 px-2 hover:bg-[#18181B]/60 rounded transition-colors flex flex-col gap-1 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] text-[#FAFAFA]">{inc.incidentType}</span>
                    <StatusPill
                      tone={inc.severity === "CRITICAL" || inc.severity === "HIGH" ? "danger" : "warning"}
                      label={`${inc.severity} · ${inc.status}`}
                    />
                  </div>
                  <p className="text-[12px] text-[#A1A1AA] line-clamp-2">{inc.description}</p>
                  <span className="font-mono text-[11px] text-[#71717A]">
                    {inc.detectedAt.slice(0, 19).replace("T", " ")} UTC
                  </span>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Incident triage & resolution">
          {!selected ? (
            <EmptyState
              title="Select an incident"
              description="Click an incident to inspect evidence references and record human review notes."
            />
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5 font-mono text-[12px]">
                <div className="text-[#FAFAFA]">{selected.incidentType}</div>
                <div className="text-[#71717A]">ID: {selected.id}</div>
                {selected.examId && <div className="text-[#A1A1AA]">Exam: {selected.examId}</div>}
                {selected.centreId && <div className="text-[#A1A1AA]">Centre: {selected.centreId}</div>}
              </div>
              <p className="text-[13px] text-[#A1A1AA]">{selected.description}</p>
              {selected.resolution && (
                <div className="rounded border border-[#27272A] bg-[#09090B] p-3 text-[12px] text-[#FAFAFA]">
                  Resolution: {selected.resolution}
                </div>
              )}
              <div>
                <FieldLabel htmlFor="inc-res">Review resolution note</FieldLabel>
                <TextArea
                  id="inc-res"
                  rows={3}
                  value={resolutionText}
                  onChange={(e) => setResolutionText(e.target.value)}
                  placeholder="Document verified root cause or escalation decision..."
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionButton variant="secondary" onClick={() => handleUpdate("INVESTIGATING")}>
                  Mark investigating
                </ActionButton>
                <ActionButton variant="primary" onClick={() => handleUpdate("RESOLVED")}>
                  Resolve
                </ActionButton>
                <ActionButton variant="secondary" onClick={() => handleUpdate("DISMISSED")}>
                  Dismiss
                </ActionButton>
              </div>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
