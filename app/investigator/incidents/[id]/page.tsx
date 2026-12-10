"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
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
  TextArea,
} from "@/components/ui/Primitives";

interface IncidentDetailPayload {
  incident: {
    id: string;
    incidentType: string;
    severity: string;
    status: string;
    examId: string | null;
    centreId: string | null;
    actorId: string | null;
    auditLogId: string | null;
    description: string;
    evidenceRefs: Record<string, unknown> | null;
    detectedAt: string;
    reviewedBy: string | null;
    resolution: string | null;
    resolvedAt: string | null;
  };
  exam: { id: string; name: string; status: string; releaseTime: string } | null;
  centre: { id: string; code: string; name: string; connectivityStatus: string } | null;
  auditEvents: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    resourceType: string;
    resourceId: string;
    outcome: string;
    reasonCode: string | null;
    timestamp: string;
  }>;
  requestLogs: Array<{
    id: string;
    method: string;
    endpoint: string;
    statusCode: number;
    durationMs: number;
    actorRole: string | null;
    outcome: string;
    timestamp: string;
  }>;
}

export default function InvestigatorIncidentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<IncidentDetailPayload | null>(null);
  const [status, setStatus] = useState<"INVESTIGATING" | "RESOLVED" | "DISMISSED">("INVESTIGATING");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/incidents/${id}`);
      if (res.ok) {
        const d: IncidentDetailPayload = await res.json();
        setData(d);
        if (
          d.incident.status === "INVESTIGATING" ||
          d.incident.status === "RESOLVED" ||
          d.incident.status === "DISMISSED"
        ) {
          setStatus(d.incident.status);
        }
        setNotes(d.incident.resolution ?? "");
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const t = setTimeout(() => void loadDetail(), 0);
    return () => clearTimeout(t);
  }, [loadDetail]);

  async function handleSaveReview(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/incidents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, resolution: notes.trim() }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          tone: "error",
          message: d?.error?.message ?? "Failed to update incident resolution",
        });
      } else {
        setFeedback({
          tone: "success",
          message: `Investigation summary saved (${status}).`,
        });
        await loadDetail();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Incident forensics"
        title={data ? data.incident.incidentType : "Incident investigation"}
        description={`Incident ID ${id}. Evidence inspection and human resolution only — frozen assignments and keys remain immutable.`}
        actions={
          <Link
            href="/investigator"
            className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[13px] font-medium text-[#FAFAFA]"
          >
            Back to queue
          </Link>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : !data ? (
        <EmptyState
          title="Incident unavailable"
          description="The requested security incident could not be retrieved."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile label="Severity" value={data.incident.severity} />
            <MetricTile label="Status" value={data.incident.status} />
            <MetricTile label="Audit Events" value={data.auditEvents.length} hint="Correlated entries" />
            <MetricTile label="Request Logs" value={data.requestLogs.length} hint="API traffic" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel title="Incident evidence & scope">
              <p className="text-[13px] leading-[20px] text-[#FAFAFA] mb-4">
                {data.incident.description}
              </p>
              <dl className="grid grid-cols-2 gap-3 text-[12px] font-mono border-t border-[#27272A] pt-4">
                <div>
                  <dt className="text-[#71717A]">DETECTED</dt>
                  <dd className="text-[#FAFAFA]">
                    {data.incident.detectedAt.slice(0, 19).replace("T", " ")} UTC
                  </dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">EXAMINATION</dt>
                  <dd className="text-[#FAFAFA]">{data.exam ? data.exam.name : data.incident.examId ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">CENTRE</dt>
                  <dd className="text-[#FAFAFA]">
                    {data.centre ? `${data.centre.code} (${data.centre.connectivityStatus})` : data.incident.centreId ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">ACTOR ID</dt>
                  <dd className="text-[#FAFAFA] truncate">{data.incident.actorId ?? "—"}</dd>
                </div>
              </dl>
              {data.incident.evidenceRefs && (
                <div className="mt-4">
                  <div className="font-mono text-[11px] text-[#71717A] mb-1.5">
                    EVIDENCE REFERENCES (NON-SECRET)
                  </div>
                  <pre className="rounded border border-[#27272A] bg-[#09090B] p-3 font-mono text-[11px] text-[#A1A1AA] overflow-x-auto">
                    {JSON.stringify(data.incident.evidenceRefs, null, 2)}
                  </pre>
                </div>
              )}
            </Panel>

            <Panel
              title="Investigation notes & resolution"
              subtitle="Document findings and transition incident state responsibly."
            >
              <form onSubmit={handleSaveReview} className="space-y-4">
                <div>
                  <FieldLabel htmlFor="rev-status">Review status</FieldLabel>
                  <SelectInput
                    id="rev-status"
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as "INVESTIGATING" | "RESOLVED" | "DISMISSED")
                    }
                  >
                    <option value="INVESTIGATING">INVESTIGATING</option>
                    <option value="RESOLVED">RESOLVED</option>
                    <option value="DISMISSED">DISMISSED</option>
                  </SelectInput>
                </div>
                <div>
                  <FieldLabel htmlFor="rev-notes">Investigation summary & notes</FieldLabel>
                  <TextArea
                    id="rev-notes"
                    rows={5}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Record verified evidence, correlated request IDs, and mitigation rationale..."
                    required
                  />
                </div>
                <ActionButton type="submit" variant="primary" disabled={saving}>
                  {saving ? "Saving..." : "Save investigation summary"}
                </ActionButton>
              </form>
            </Panel>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel title="Related audit trail">
              {data.auditEvents.length === 0 ? (
                <EmptyState title="No related audit events" description="No correlated audit records matched this actor or exam." />
              ) : (
                <div className="space-y-2">
                  {data.auditEvents.map((a) => (
                    <div key={a.id} className="rounded border border-[#27272A] bg-[#09090B] p-3 text-[12px] font-mono">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#FAFAFA]">{a.action}</span>
                        <StatusPill tone={a.outcome === "ALLOWED" ? "success" : "danger"} label={a.outcome} />
                      </div>
                      <div className="text-[11px] text-[#71717A] mt-1">
                        {a.timestamp.slice(0, 19).replace("T", " ")} UTC · {a.actorRole ?? "SYSTEM"} · {a.resourceType}:{a.resourceId}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Related API request logs">
              {data.requestLogs.length === 0 ? (
                <EmptyState title="No related request traffic" description="No correlated API telemetry matched this incident." />
              ) : (
                <div className="space-y-2">
                  {data.requestLogs.map((r) => (
                    <div key={r.id} className="rounded border border-[#27272A] bg-[#09090B] p-3 text-[12px] font-mono">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#FAFAFA]">
                          {r.method} {r.endpoint}
                        </span>
                        <StatusPill
                          tone={r.statusCode < 400 ? "success" : "danger"}
                          label={`${r.statusCode} · ${r.durationMs}ms`}
                        />
                      </div>
                      <div className="text-[11px] text-[#71717A] mt-1">
                        {r.timestamp.slice(0, 19).replace("T", " ")} UTC · {r.actorRole ?? "ANON"} · {r.outcome}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
