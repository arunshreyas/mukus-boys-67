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

interface RequestLogRow {
  id: string;
  requestId: string;
  timestamp: string;
  method: string;
  endpoint: string;
  statusCode: number;
  durationMs: number;
  actorId: string | null;
  actorRole: string | null;
  outcome: string;
  reasonCode: string | null;
  examId: string | null;
  centreId: string | null;
}

export default function TrusteeRequestLogsPage() {
  const [items, setItems] = useState<RequestLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [page, setPage] = useState(1);
  const [method, setMethod] = useState("");
  const [outcome, setOutcome] = useState("");
  const [statusCode, setStatusCode] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selected, setSelected] = useState<RequestLogRow | null>(null);

  const loadLogs = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "25",
    });
    if (method) params.set("method", method);
    if (outcome) params.set("outcome", outcome);
    if (statusCode.trim()) params.set("statusCode", statusCode.trim());
    if (endpoint.trim()) params.set("endpoint", endpoint.trim());
    if (search.trim()) params.set("search", search.trim());
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);

    const res = await fetch(`/api/v1/request-logs?${params.toString()}`);
    if (res.ok) {
      const d = await res.json();
      setItems(d.items ?? []);
      setTotal(d.total ?? 0);
      setSummary(d.summary ?? {});
    }
  }, [page, method, outcome, statusCode, endpoint, search, dateFrom, dateTo]);

  useEffect(() => {
    const t = setTimeout(() => void loadLogs(), 0);
    return () => clearTimeout(t);
  }, [loadLogs]);

  return (
    <div className="space-y-8">
      <PageHeader
        badge="HTTP traffic telemetry"
        title="API request logs"
        description="Searchable HTTP request log capturing endpoint, method, status code, duration, actor role, and authorisation outcome without storing tokens or request bodies."
        actions={
          <ActionButton variant="secondary" onClick={() => void loadLogs()}>
            Refresh
          </ActionButton>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile label="Total Matching" value={total} />
        <MetricTile label="Allowed" value={summary.ALLOWED ?? 0} />
        <MetricTile label="Denied" value={summary.DENIED ?? 0} />
        <MetricTile label="Errors" value={summary.ERROR ?? 0} />
      </div>

      <Panel title="Filter API traffic">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2">
            <FieldLabel htmlFor="rl-search">Correlation ID / Search</FieldLabel>
            <TextInput
              id="rl-search"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="requestId, examId, reason..."
            />
          </div>
          <div>
            <FieldLabel htmlFor="rl-endpoint">Endpoint</FieldLabel>
            <TextInput
              id="rl-endpoint"
              value={endpoint}
              onChange={(e) => {
                setPage(1);
                setEndpoint(e.target.value);
              }}
              placeholder="/api/v1/..."
            />
          </div>
          <div>
            <FieldLabel htmlFor="rl-method">Method</FieldLabel>
            <SelectInput
              id="rl-method"
              value={method}
              onChange={(e) => {
                setPage(1);
                setMethod(e.target.value);
              }}
            >
              <option value="">All</option>
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PATCH">PATCH</option>
              <option value="PUT">PUT</option>
            </SelectInput>
          </div>
          <div>
            <FieldLabel htmlFor="rl-status">Status Code</FieldLabel>
            <SelectInput
              id="rl-status"
              value={statusCode}
              onChange={(e) => {
                setPage(1);
                setStatusCode(e.target.value);
              }}
            >
              <option value="">All</option>
              <option value="200">200 OK</option>
              <option value="201">201 Created</option>
              <option value="401">401 Unauthenticated</option>
              <option value="403">403 Forbidden</option>
              <option value="409">409 Conflict</option>
              <option value="422">422 Invalid</option>
              <option value="500">500 Error</option>
            </SelectInput>
          </div>
          <div>
            <FieldLabel htmlFor="rl-outcome">Outcome</FieldLabel>
            <SelectInput
              id="rl-outcome"
              value={outcome}
              onChange={(e) => {
                setPage(1);
                setOutcome(e.target.value);
              }}
            >
              <option value="">All</option>
              <option value="ALLOWED">ALLOWED</option>
              <option value="DENIED">DENIED</option>
              <option value="ERROR">ERROR</option>
            </SelectInput>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 max-w-md">
          <div>
            <FieldLabel htmlFor="rl-from">From (UTC)</FieldLabel>
            <TextInput id="rl-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div>
            <FieldLabel htmlFor="rl-to">To (UTC)</FieldLabel>
            <TextInput id="rl-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
        </div>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-4 items-start">
        <Panel
          title="Recorded API requests"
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
            <EmptyState
              title="No matching API requests"
              description="Interact with API endpoints or clear filters to inspect traffic."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[#27272A] font-mono text-[11px] uppercase text-[#71717A]">
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 pr-3">Method / Endpoint</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Duration</th>
                    <th className="py-2">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272A]">
                  {items.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => setSelected(r)}
                      className="cursor-pointer hover:bg-[#18181B]/70"
                    >
                      <td className="py-2 pr-3 font-mono text-[#71717A] whitespace-nowrap">
                        {r.timestamp.slice(11, 19)}
                      </td>
                      <td className="py-2 pr-3 font-mono text-[#FAFAFA] max-w-[260px] truncate">
                        {r.method} {r.endpoint}
                      </td>
                      <td className="py-2 pr-3">
                        <StatusPill
                          tone={r.statusCode < 400 ? "success" : r.statusCode < 500 ? "warning" : "danger"}
                          label={String(r.statusCode)}
                        />
                      </td>
                      <td className="py-2 pr-3 font-mono text-[#A1A1AA]">{r.durationMs}ms</td>
                      <td className="py-2 font-mono text-[#A1A1AA]">{r.actorRole ?? "ANON"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Request detail panel" subtitle="Click any row to inspect correlation metadata.">
          {!selected ? (
            <EmptyState
              title="No request selected"
              description="Select a row from the table to inspect its correlation ID and failure reason."
            />
          ) : (
            <div className="space-y-3 font-mono text-[12px]">
              <div>
                <div className="text-[10px] text-[#71717A]">CORRELATION ID</div>
                <div className="text-[#FAFAFA] break-all">{selected.requestId}</div>
              </div>
              <div>
                <div className="text-[10px] text-[#71717A]">ENDPOINT</div>
                <div className="text-[#FAFAFA]">{selected.method} {selected.endpoint}</div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] text-[#71717A]">STATUS</div>
                  <div className="text-[#FAFAFA]">{selected.statusCode} ({selected.outcome})</div>
                </div>
                <div>
                  <div className="text-[10px] text-[#71717A]">DURATION</div>
                  <div className="text-[#FAFAFA]">{selected.durationMs} ms</div>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#71717A]">ACTOR</div>
                <div className="text-[#A1A1AA]">{selected.actorRole ?? "NONE"} · {selected.actorId ?? "ANON"}</div>
              </div>
              {selected.examId && (
                <div>
                  <div className="text-[10px] text-[#71717A]">EXAM ID</div>
                  <div className="text-[#A1A1AA]">{selected.examId}</div>
                </div>
              )}
              {selected.reasonCode && (
                <div>
                  <div className="text-[10px] text-[#71717A]">REASON CODE</div>
                  <div className="text-[#FCA5A5] break-words">{selected.reasonCode}</div>
                </div>
              )}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
