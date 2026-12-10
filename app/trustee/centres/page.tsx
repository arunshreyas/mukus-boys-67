"use client";

import React, { useCallback, useEffect, useState } from "react";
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

interface CentreRow {
  id: string;
  code: string;
  name: string;
  registeredLocation: string;
  connectivityStatus: string;
  connectivitySource: string | null;
  lastHeartbeat: string | null;
  keyVersion: number;
  status: string;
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

export default function TrusteeCentresPage() {
  const [centres, setCentres] = useState<CentreRow[]>([]);
  const [stats, setStats] = useState<CentreStats | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [seed, setSeed] = useState("demo-outage-2026");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const loadCentres = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "20",
    });
    if (statusFilter) params.set("connectivityStatus", statusFilter);
    if (search.trim()) params.set("search", search.trim());

    const [listRes, statsRes] = await Promise.all([
      fetch(`/api/v1/centres?${params.toString()}`),
      fetch("/api/v1/centres/stats"),
    ]);

    if (listRes.ok) {
      const d = await listRes.json();
      setCentres(d.items ?? []);
      setTotal(d.total ?? 0);
    }
    if (statsRes.ok) {
      const d = await statsRes.json();
      setStats(d.stats ?? d);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => void loadCentres(), 0);
    return () => clearTimeout(t);
  }, [loadCentres]);

  async function handleSimulate() {
    setFeedback(null);
    const res = await fetch("/api/v1/centres/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed: seed.trim() || "demo-outage-2026", offlineCount: 100 }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Simulation failed" });
    } else {
      setFeedback({
        tone: "success",
        message: `Simulated 400 ONLINE / 100 OFFLINE centres (seed: ${seed}).`,
      });
      loadCentres();
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="500-centre network"
        title="Examination centre management"
        description="Monitor registered examination centres, connectivity telemetry (ONLINE, OFFLINE, UNKNOWN), X25519 credential versions, and seeded outage simulations."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Total Centres"
          value={stats?.total ?? 500}
          hint={
            stats?.bySource
              ? `Live HB: ${stats.bySource.HEARTBEAT} · Sim: ${stats.bySource.SIMULATION}`
              : "CTR-001 through CTR-500"
          }
        />
        <MetricTile label="Online Centres" value={stats?.online ?? "—"} hint="Authenticated API release channel" />
        <MetricTile label="Offline Centres" value={stats?.offline ?? "—"} hint="Compact ≤200B SMS release channel" />
        <MetricTile label="Unknown State" value={stats?.unknown ?? "—"} hint="Awaiting heartbeat / simulation" />
      </div>

      <Panel
        title="Filters & development outage simulation"
        subtitle="Connectivity state never grants paper decryption capability alone."
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div>
            <FieldLabel htmlFor="ctr-search">Search centre</FieldLabel>
            <TextInput
              id="ctr-search"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="CTR-025 or Zone-1..."
            />
          </div>
          <div>
            <FieldLabel htmlFor="ctr-conn">Connectivity</FieldLabel>
            <SelectInput
              id="ctr-conn"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
            >
              <option value="">All statuses</option>
              <option value="ONLINE">ONLINE</option>
              <option value="OFFLINE">OFFLINE</option>
              <option value="UNKNOWN">UNKNOWN</option>
            </SelectInput>
          </div>
          <div>
            <FieldLabel htmlFor="ctr-seed">Simulation seed (Dev)</FieldLabel>
            <TextInput
              id="ctr-seed"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
            />
          </div>
          <ActionButton variant="secondary" onClick={handleSimulate}>
            Simulate 400 / 100
          </ActionButton>
        </div>
      </Panel>

      <Panel
        title={`Registered centres (${total})`}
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
              disabled={centres.length < 20}
              onClick={() => setPage((p) => p + 1)}
              className="px-2.5 py-1 text-[11px]"
            >
              Next
            </ActionButton>
          </div>
        }
      >
        {centres.length === 0 ? (
          <EmptyState title="No centres match filters" description="Adjust search or connectivity filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-[#27272A] font-mono text-[11px] uppercase text-[#71717A]">
                  <th className="py-2.5 pr-4">Code</th>
                  <th className="py-2.5 pr-4">Centre &amp; Location</th>
                  <th className="py-2.5 pr-4">Connectivity</th>
                  <th className="py-2.5 pr-4">Source</th>
                  <th className="py-2.5">Key Version</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272A]">
                {centres.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-4 font-mono text-[#FAFAFA]">{c.code}</td>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium text-[#FAFAFA]">{c.name}</div>
                      <div className="font-mono text-[11px] text-[#71717A]">{c.registeredLocation}</div>
                    </td>
                    <td className="py-2.5 pr-4">
                      <StatusPill
                        tone={
                          c.connectivityStatus === "ONLINE"
                            ? "success"
                            : c.connectivityStatus === "OFFLINE"
                            ? "warning"
                            : "neutral"
                        }
                        label={c.connectivityStatus}
                      />
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[12px] text-[#A1A1AA]">
                      {c.connectivitySource ?? "—"}
                    </td>
                    <td className="py-2.5 font-mono text-[12px] text-[#A1A1AA]">
                      X25519 v{c.keyVersion}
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
