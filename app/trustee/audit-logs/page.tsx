"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ActionButton,
  EmptyState,
  FieldLabel,
  MetricTile,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
  TextInput,
} from "@/components/ui/Primitives";

interface AuditRow {
  id: string;
  requestId: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: string;
  reasonCode: string | null;
  previousHash: string;
  entryHash: string;
  timestamp: string;
}

interface ChainIntegrity {
  totalEntries: number;
  verifiedEntries: number;
  hashMismatches: number;
  brokenLinks: number;
  passed: boolean;
}

export default function TrusteeAuditLogsPage() {
  const [items, setItems] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [chain, setChain] = useState<ChainIntegrity | null>(null);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [outcome, setOutcome] = useState("");
  const [actorRole, setActorRole] = useState("");
  const [search, setSearch] = useState("");

  const loadAudit = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "25",
    });
    if (action.trim()) params.set("action", action.trim());
    if (outcome) params.set("outcome", outcome);
    if (actorRole) params.set("actorRole", actorRole);
    if (search.trim()) params.set("search", search.trim());

    const res = await fetch(`/api/v1/audit?${params.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setItems(d.items ?? []);
      setTotal(d.total ?? 0);
      setChain(d.chainIntegrity ?? null);
    }
  }, [page, action, outcome, actorRole, search]);

  useEffect(() => {
    const t = setTimeout(() => void loadAudit(), 0);
    return () => clearTimeout(t);
  }, [loadAudit]);

  const chainValid =
    chain && chain.hashMismatches === 0 && chain.brokenLinks === 0;

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Tamper-evident ledger"
        title="Audit trail"
        description="Read-only domain event ledger chained via SHA-256 and serialised PostgreSQL advisory locks. Historical records cannot be edited or deleted through the UI."
        actions={
          <StatusPill
            tone={chainValid ? "success" : "danger"}
            label={chain ? (chainValid ? "HASH CHAIN INTACT" : "CHAIN MISMATCH") : "VERIFYING"}
          />
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile label="Audit Entries" value={total} />
        <MetricTile label="Verified Entries" value={chain?.verifiedEntries ?? 0} />
        <MetricTile label="Hash Mismatches" value={chain?.hashMismatches ?? 0} />
        <MetricTile label="Broken Links" value={chain?.brokenLinks ?? 0} />
      </div>

      <Panel title="Filter security & domain decisions">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <FieldLabel htmlFor="au-search">Search action / resource / ID</FieldLabel>
            <TextInput
              id="au-search"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Exam, TRUSTEE, freeze..."
            />
          </div>
          <div>
            <FieldLabel htmlFor="au-action">Action contains</FieldLabel>
            <TextInput
              id="au-action"
              value={action}
              onChange={(e) => {
                setPage(1);
                setAction(e.target.value);
              }}
              placeholder="TRUSTEE_RELEASE_APPROVED"
            />
          </div>
          <div>
            <FieldLabel htmlFor="au-role">Actor role</FieldLabel>
            <SelectInput
              id="au-role"
              value={actorRole}
              onChange={(e) => {
                setPage(1);
                setActorRole(e.target.value);
              }}
            >
              <option value="">All roles</option>
              <option value="ADMIN">ADMIN</option>
              <option value="TRUSTEE">TRUSTEE</option>
              <option value="CENTRE_OPERATOR">CENTRE_OPERATOR</option>
              <option value="SETTER">SETTER</option>
              <option value="INVESTIGATOR">INVESTIGATOR</option>
              <option value="STUDENT">STUDENT</option>
            </SelectInput>
          </div>
          <div>
            <FieldLabel htmlFor="au-outcome">Outcome</FieldLabel>
            <SelectInput
              id="au-outcome"
              value={outcome}
              onChange={(e) => {
                setPage(1);
                setOutcome(e.target.value);
              }}
            >
              <option value="">All outcomes</option>
              <option value="ALLOWED">ALLOWED</option>
              <option value="DENIED">DENIED</option>
              <option value="ERROR">ERROR</option>
            </SelectInput>
          </div>
        </div>
      </Panel>

      <Panel
        title="Immutable audit events"
        rightSlot={
          <div className="flex items-center gap-2 font-mono text-[12px]">
            <ActionButton
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 text-[11px]"
            >
              Prev
            </ActionButton>
            <span className="text-[#A1A1AA]">Page {page}</span>
            <ActionButton
              variant="secondary"
              disabled={items.length < 25}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 text-[11px]"
            >
              Next
            </ActionButton>
          </div>
        }
      >
        {items.length === 0 ? (
          <EmptyState title="No audit records match filters" description="Adjust filters to inspect history." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[#27272A] font-mono text-[11px] uppercase text-[#71717A]">
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Action &amp; Resource</th>
                  <th className="py-2 pr-3">Actor Role</th>
                  <th className="py-2 pr-3">Outcome</th>
                  <th className="py-2">Entry Hash (SHA-256)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {items.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 pr-3 font-mono text-[#71717A] whitespace-nowrap">
                      {a.timestamp.slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-mono text-[#FAFAFA]">{a.action}</div>
                      <div className="font-mono text-[11px] text-[#71717A]">
                        {a.resourceType} {a.resourceId ? `· ${a.resourceId}` : ""}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[#A1A1AA]">{a.actorRole ?? "SYSTEM"}</td>
                    <td className="py-2.5 pr-3">
                      <StatusPill
                        tone={a.outcome === "ALLOWED" ? "success" : "danger"}
                        label={a.reasonCode ? `${a.outcome} (${a.reasonCode})` : a.outcome}
                      />
                    </td>
                    <td className="py-2.5 font-mono text-[11px] text-[#71717A]">
                      {a.entryHash.slice(0, 18)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
