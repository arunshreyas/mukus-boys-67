"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ActionButton,
  EmptyState,
  FieldLabel,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
  TextInput,
} from "@/components/ui/Primitives";

interface AuditItem {
  id: string;
  requestId: string;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: string;
  reasonCode: string | null;
  timestamp: string;
}

interface RequestItem {
  id: string;
  requestId: string;
  method: string;
  endpoint: string;
  statusCode: number;
  durationMs: number;
  actorRole: string | null;
  outcome: string;
  reasonCode: string | null;
  timestamp: string;
}

export default function InvestigatorLogsPage() {
  const [tab, setTab] = useState<"audit" | "requests">("audit");
  const [search, setSearch] = useState("");
  const [outcome, setOutcome] = useState("");
  const [auditItems, setAuditItems] = useState<AuditItem[]>([]);
  const [reqItems, setReqItems] = useState<RequestItem[]>([]);
  const [chainPassed, setChainPassed] = useState<boolean | null>(null);
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: "1", pageSize: "30" });
      if (search.trim()) qs.set("search", search.trim());
      if (outcome) qs.set("outcome", outcome);

      const [auRes, rqRes] = await Promise.all([
        fetch(`/api/v1/audit?${qs.toString()}`),
        fetch(`/api/v1/request-logs?${qs.toString()}`),
      ]);
      if (auRes.ok) {
        const d = await auRes.json();
        setAuditItems(d.items ?? []);
        setChainPassed(d.chainIntegrity?.passed ?? null);
        setVerifiedCount(d.chainIntegrity?.verifiedEntries ?? 0);
      }
      if (rqRes.ok) {
        const d = await rqRes.json();
        setReqItems(d.items ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [search, outcome]);

  useEffect(() => {
    const t = setTimeout(() => void loadLogs(), 0);
    return () => clearTimeout(t);
  }, [loadLogs]);

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Read-only forensic trail"
        title="Audit trail & API telemetry"
        description="Inspect correlated security events and non-secret HTTP request metadata. Request logs reflect API traffic; audit logs record cryptographic decisions."
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <MetricTile
          label="Hash Chain Status"
          value={chainPassed === null ? "—" : chainPassed ? "INTACT" : "BROKEN"}
          hint={`${verifiedCount} entries verified`}
        />
        <MetricTile label="Audit Events" value={auditItems.length} hint="Page snapshot" />
        <MetricTile label="API Requests" value={reqItems.length} hint="Metadata only (no payloads)" />
      </div>

      <Panel title="Filter & switch log stream">
        <div className="flex flex-wrap gap-2 mb-4">
          <ActionButton
            variant={tab === "audit" ? "primary" : "secondary"}
            onClick={() => setTab("audit")}
          >
            Audit Trail ({auditItems.length})
          </ActionButton>
          <ActionButton
            variant={tab === "requests" ? "primary" : "secondary"}
            onClick={() => setTab("requests")}
          >
            API Request Logs ({reqItems.length})
          </ActionButton>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="log-search">Search action, endpoint, or request ID</FieldLabel>
            <TextInput
              id="log-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search logs..."
            />
          </div>
          <div>
            <FieldLabel htmlFor="log-outcome">Outcome</FieldLabel>
            <SelectInput
              id="log-outcome"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            >
              <option value="">All outcomes</option>
              <option value="ALLOWED">ALLOWED</option>
              <option value="DENIED">DENIED</option>
            </SelectInput>
          </div>
        </div>
      </Panel>

      <Panel title={tab === "audit" ? "Tamper-evident AuditLog" : "HTTP ApiRequestLog"}>
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : tab === "audit" ? (
          auditItems.length === 0 ? (
            <EmptyState title="No audit events" description="No matching audit events found." />
          ) : (
            <div className="space-y-2">
              {auditItems.map((a) => (
                <div key={a.id} className="rounded border border-[#27272A] bg-[#09090B] p-3 font-mono text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[#FAFAFA]">{a.action}</span>
                    <StatusPill tone={a.outcome === "ALLOWED" ? "success" : "danger"} label={a.outcome} />
                  </div>
                  <div className="text-[11px] text-[#71717A] mt-1">
                    {a.timestamp.slice(0, 19).replace("T", " ")} UTC · {a.actorRole ?? "SYSTEM"} · {a.resourceType}:{a.resourceId}
                    {a.reasonCode ? ` · ${a.reasonCode}` : ""}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : reqItems.length === 0 ? (
          <EmptyState title="No API requests" description="No matching request telemetry found." />
        ) : (
          <div className="space-y-2">
            {reqItems.map((r) => (
              <div key={r.id} className="rounded border border-[#27272A] bg-[#09090B] p-3 font-mono text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#FAFAFA]">
                    {r.method} {r.endpoint}
                  </span>
                  <StatusPill
                    tone={r.statusCode < 400 ? "success" : "danger"}
                    label={`${r.statusCode} · ${r.durationMs}ms`}
                  />
                </div>
                <div className="text-[11px] text-[#71717A] mt-1">
                  {r.timestamp.slice(0, 19).replace("T", " ")} UTC · {r.actorRole ?? "ANON"} · req:{r.requestId.slice(0, 8)}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
