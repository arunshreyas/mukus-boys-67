"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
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
} from "@/components/ui/Primitives";

interface CentreInfo {
  id: string;
  code: string;
  name: string;
  registeredLocation: string;
  connectivityStatus: string;
  effectiveConnectivityStatus?: string;
  connectivitySource?: string | null;
  keyVersion: number;
}

interface RosterCandidate {
  id: string;
  rollNumber: string;
  fullName: string;
  seatNumber: number | null;
  workstationId: string | null;
  eligibilityStatus: string;
  attendanceStatus: string;
  operatorConfirmedAt: string | null;
  workstation: { id: string; code: string; seatNumber: number; operationalStatus: string } | null;
  attempt: { id: string; attemptStatus: string; syncStatus: string } | null;
  result: { id: string; score: number; maxScore: number; publicationStatus: string } | null;
}

interface WorkstationItem {
  id: string;
  code: string;
  seatNumber: number;
  credentialKeyId: string;
  credentialVersion: number;
  registrationStatus: string;
  operationalStatus: string;
  localNetworkOnline: boolean;
  candidate: {
    id: string;
    rollNumber: string;
    fullName: string;
    attendanceStatus: string;
    attempt: { attemptStatus: string; syncStatus: string } | null;
  } | null;
}

interface RuntimeMeta {
  status: string;
  runtimeMode: string;
  packageUnlockedAt: string | null;
  releaseChannel: string | null;
  lastLocalSyncAt: string | null;
}

interface SyncBatchRow {
  id: string;
  batchId: string;
  status: string;
  submittedCount: number;
  acceptedCount: number;
  duplicateCount: number;
  conflictCount: number;
  receivedAt: string;
}

interface PackageMeta {
  id: string;
  paperId: string;
  packageVersion: number;
  manifestHash: string;
  ciphertextSha256: string;
}

export default function CentrePortalPage() {
  const [centre, setCentre] = useState<CentreInfo | null>(null);
  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string; releaseTime: string }>>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [candidates, setCandidates] = useState<RosterCandidate[]>([]);
  const [workstations, setWorkstations] = useState<WorkstationItem[]>([]);
  const [runtime, setRuntime] = useState<RuntimeMeta | null>(null);
  const [syncRecords, setSyncRecords] = useState<SyncBatchRow[]>([]);
  const [pkgMeta, setPkgMeta] = useState<PackageMeta | null>(null);
  const [distStatus, setDistStatus] = useState<string | null>(null);
  const [issuedCompactPayload, setIssuedCompactPayload] = useState<string | null>(null);
  const [rotatedSecretNotice, setRotatedSecretNotice] = useState<string | null>(null);
  const [syncFile, setSyncFile] = useState<File | null>(null);
  const [syncUploadPending, setSyncUploadPending] = useState(false);
  const [reassignSeatByCand, setReassignSeatByCand] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "info";
    message: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/v1/centres/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const record = d?.centre ?? (d?.id ? d : null);
        if (record) setCentre(record);
      })
      .catch(() => undefined);

    fetch("/api/v1/exams?page=1&pageSize=20")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = d?.items ?? [];
        setExams(list);
        if (list[0]) setSelectedExamId(list[0].id);
      })
      .catch(() => undefined);
  }, []);

  const loadCentreExamData = useCallback(async (examId: string) => {
    if (!examId) return;
    setPkgMeta(null);
    setDistStatus(null);
    setIssuedCompactPayload(null);

    const [rosterRes, pkgRes] = await Promise.all([
      fetch(`/api/v1/centres/me/exams/${examId}/roster`),
      fetch(`/api/v1/centres/me/package/${examId}`),
    ]);
    if (rosterRes.ok) {
      const d = await rosterRes.json();
      setCandidates(d.candidates ?? []);
      setWorkstations(d.workstations ?? []);
      setRuntime(d.runtime ?? null);
      setSyncRecords(d.syncRecords ?? []);
    }
    if (pkgRes.ok) {
      const p = await pkgRes.json();
      setPkgMeta(p.package ?? null);
      setDistStatus(p.distribution?.status ?? null);
    }
  }, []);

  useEffect(() => {
    if (!selectedExamId) return;
    const timer = setTimeout(() => void loadCentreExamData(selectedExamId), 0);
    return () => clearTimeout(timer);
  }, [selectedExamId, loadCentreExamData]);

  async function handleHeartbeat() {
    setFeedback(null);
    const res = await fetch("/api/v1/centres/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: data?.error?.message ?? "Heartbeat failed" });
    } else {
      setFeedback({ tone: "success", message: "External connectivity heartbeat recorded." });
      if (data?.centre) setCentre(data.centre);
    }
  }

  async function handleAcknowledgePackage() {
    if (!selectedExamId || !pkgMeta) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/centres/me/package/${selectedExamId}/acknowledge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ciphertextSha256: pkgMeta.ciphertextSha256,
        verifiedOffline: false,
      }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Acknowledgement failed" });
    } else {
      setDistStatus(d.distribution?.status ?? "VERIFIED");
      setFeedback({ tone: "success", message: "Encrypted package SHA-256 checksum verified & acknowledged." });
    }
  }

  async function handleDownloadBundle() {
    if (!selectedExamId) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/centres/me/exams/${selectedExamId}/bundle`);
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Failed to export centre bundle" });
      return;
    }
    const blob = new Blob([JSON.stringify(d.bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${centre?.code ?? "centre"}-${selectedExamId}-bundle.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({
      tone: "success",
      message: `Exported scoped pre-distribution bundle (${d.bundle.candidates.length} candidates, ${d.bundle.workstations.length} workstations).`,
    });
    await loadCentreExamData(selectedExamId);
  }

  async function handleRequestRelease(channel: "ONLINE_API" | "OFFLINE_SMS_COMPACT") {
    if (!selectedExamId) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/exams/${selectedExamId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Release denied by security gate" });
      return;
    }
    const compact = d?.release?.compactPayloadFramed ?? d?.release?.compactPayload ?? null;
    if (compact) setIssuedCompactPayload(String(compact));
    setFeedback({
      tone: "success",
      message: `Authorised release payload issued (${d.release?.metrics?.totalTransmittedBytes ?? "≤200"} bytes via ${d.release?.channel}).`,
    });
    await loadCentreExamData(selectedExamId);
  }

  async function handleConfirmCandidate(candidateId: string, attendanceStatus: "PRESENT" | "ABSENT") {
    if (!selectedExamId) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/centres/me/exams/${selectedExamId}/roster/manage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "CONFIRM_IDENTITY", candidateId, attendanceStatus }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Candidate confirmation failed" });
      return;
    }
    setFeedback({ tone: "success", message: `Candidate identity/attendance marked ${attendanceStatus}.` });
    await loadCentreExamData(selectedExamId);
  }

  async function handleReassignSeat(candidateId: string) {
    if (!selectedExamId) return;
    const targetSeat = Number(reassignSeatByCand[candidateId]);
    if (!Number.isInteger(targetSeat) || targetSeat < 1 || targetSeat > 50) {
      setFeedback({ tone: "error", message: "Enter a valid target seat number (1..50)." });
      return;
    }
    setFeedback(null);
    const res = await fetch(`/api/v1/centres/me/exams/${selectedExamId}/roster/manage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "REASSIGN_SEAT",
        candidateId,
        targetSeatNumber: targetSeat,
      }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Seat reassignment failed" });
      return;
    }
    setFeedback({ tone: "success", message: `Reassigned candidate to seat #${targetSeat} (audit logged).` });
    await loadCentreExamData(selectedExamId);
  }

  async function handleRotateWorkstation(workstationId: string) {
    setFeedback(null);
    setRotatedSecretNotice(null);
    const res = await fetch("/api/v1/centres/me/workstations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workstationId }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Credential rotation failed" });
      return;
    }
    setRotatedSecretNotice(
      `One-time secret for ${d.code} (v${d.credentialVersion}): ${d.oneTimeDeviceSecret}`
    );
    setFeedback({ tone: "success", message: `Rotated device credential for ${d.code}.` });
    await loadCentreExamData(selectedExamId);
  }

  async function handleUploadSync() {
    if (!selectedExamId || !syncFile || syncUploadPending) return;
    setFeedback(null);
    setSyncUploadPending(true);
    try {
      const parsed: unknown = JSON.parse(await syncFile.text());
      const res = await fetch(`/api/v1/centres/me/exams/${selectedExamId}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bundle: parsed }),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: result?.error?.message ?? "Sync failed" });
        return;
      }
      setSyncFile(null);
      setFeedback({
        tone: result.conflictCount > 0 ? "info" : "success",
        message: `Sync batch ${result.batchId} (${result.status}): ${result.acceptedCount} accepted, ${result.duplicateCount} duplicate, ${result.conflictCount} conflicts.`,
      });
      await loadCentreExamData(selectedExamId);
    } catch (error) {
      setFeedback({
        tone: "error",
        message: error instanceof SyntaxError ? "The selected file is not a valid JSON batch." : "Sync interrupted. Retry with the same exported batch.",
      });
    } finally {
      setSyncUploadPending(false);
    }
  }

  const extConn = centre?.effectiveConnectivityStatus ?? centre?.connectivityStatus ?? "UNKNOWN";
  const activeSessions = workstations.filter((w) => w.operationalStatus === "IN_PROGRESS").length;
  const submittedCount = workstations.filter((w) => w.operationalStatus === "SUBMITTED").length;

  return (
    <div className="space-y-8">
      <PageHeader
        badge={
          centre
            ? `${centre.code} · EXT ${extConn}${centre.connectivitySource ? ` (${centre.connectivitySource})` : ""}`
            : "Centre operations"
        }
        title={centre ? centre.name : "Centre examination operations"}
        description="Operate a 50-workstation computer examination centre: pre-stage scoped encrypted bundles, unlock via API or <=200-byte token at T, confirm candidate check-ins, monitor all 50 seats, and sync offline submissions."
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="secondary" onClick={handleHeartbeat}>
              Send external heartbeat
            </ActionButton>
            <Link
              href={selectedExamId ? `/centre/offline?examId=${selectedExamId}` : "/centre/offline"}
              className="inline-flex items-center justify-center rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B] hover:opacity-90"
            >
              Offline runtime unlock
            </Link>
          </div>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}
      {rotatedSecretNotice && (
        <div className="rounded border border-[#22C55E]/40 bg-[#09090B] p-3 font-mono text-[12px] text-[#86EFAC] break-all">
          {rotatedSecretNotice}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Workstations"
          value={`${workstations.length}/50`}
          hint={`${activeSessions} active · ${submittedCount} submitted`}
        />
        <MetricTile
          label="Centre Roster"
          value={`${candidates.length}/50`}
          hint={`${candidates.filter((c) => c.attendanceStatus === "PRESENT").length} confirmed present`}
        />
        <MetricTile
          label="Local Runtime State"
          value={runtime?.status ?? "UNINITIALIZED"}
          hint={runtime?.runtimeMode ?? "No bundle staged"}
        />
        <MetricTile
          label="Centre Connectivity"
          value={`EXT ${extConn}`}
          hint="Check local connectivity in the LAN console"
        />
      </div>

      <Panel
        title="National examination package, bundle staging & release"
        subtitle="Disconnected centres pre-download their strictly scoped centre bundle before cutoff and unlock all 50 seats digitally via local LAN runtime."
        rightSlot={
          <div className="flex flex-wrap gap-2">
            {pkgMeta && distStatus !== "VERIFIED" && (
              <ActionButton variant="secondary" onClick={handleAcknowledgePackage}>
                Acknowledge checksum
              </ActionButton>
            )}
            {pkgMeta && (
              <ActionButton variant="secondary" onClick={handleDownloadBundle}>
                Export pre-distribution bundle
              </ActionButton>
            )}
            <ActionButton
              variant="primary"
              disabled={!selectedExamId}
              onClick={() =>
                handleRequestRelease(extConn === "OFFLINE" ? "OFFLINE_SMS_COMPACT" : "ONLINE_API")
              }
            >
              Request release ({extConn === "OFFLINE" ? "≤200B token" : "Online API"})
            </ActionButton>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="max-w-md">
            <FieldLabel htmlFor="centre-exam">Assigned national examination</FieldLabel>
            <SelectInput
              id="centre-exam"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
            >
              {exams.length === 0 && <option value="">No examinations found</option>}
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.status})
                </option>
              ))}
            </SelectInput>
          </div>

          {pkgMeta ? (
            <div className="rounded border border-[#27272A] bg-[#09090B] p-3 text-[12px] space-y-1.5 font-mono">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#FAFAFA]">
                  Package {pkgMeta.id} (v{pkgMeta.packageVersion})
                </span>
                <StatusPill
                  tone={distStatus === "VERIFIED" ? "success" : "warning"}
                  label={`DISTRIBUTION: ${distStatus ?? "AVAILABLE"}`}
                />
              </div>
              <div className="text-[#71717A] break-all">Manifest SHA-256: {pkgMeta.manifestHash}</div>
            </div>
          ) : (
            <div className="text-[13px] text-[#A1A1AA]">
              Encrypted package not yet generated/distributed for this exam.
            </div>
          )}

          {issuedCompactPayload && (
            <div className="rounded border border-[#22C55E]/40 bg-[#09090B] p-3 font-mono text-[12px] space-y-1">
              <div className="text-[#86EFAC]">Compact Release Token (≤200 bytes):</div>
              <div className="break-all text-[#FAFAFA]">{issuedCompactPayload}</div>
            </div>
          )}
        </div>
      </Panel>

      <Panel
        title={`Candidate roster & seat verification (${candidates.length}/50)`}
        subtitle="Verify candidate identity/attendance before workstation login and perform audited seat reassignments."
      >
        {candidates.length === 0 ? (
          <EmptyState
            title="No roster candidates assigned"
            description="Candidates imported by trustees for this centre will appear here."
          />
        ) : (
          <div className="divide-y divide-[#27272A]">
            {candidates.map((cand) => (
              <div key={cand.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-medium text-[#FAFAFA]">
                    {cand.fullName} <span className="font-mono text-[#A1A1AA]">({cand.rollNumber})</span>
                  </div>
                  <div className="font-mono text-[11px] text-[#71717A]">
                    Seat #{cand.seatNumber ?? "—"} · {cand.workstation?.code ?? "Unassigned"} ·{" "}
                    {cand.attempt?.attemptStatus ?? "NOT_STARTED"}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill
                    tone={cand.attendanceStatus === "PRESENT" ? "success" : "neutral"}
                    label={cand.attendanceStatus}
                  />
                  <ActionButton
                    variant="secondary"
                    onClick={() => handleConfirmCandidate(cand.id, "PRESENT")}
                    className="px-2.5 py-1 text-[11px]"
                  >
                    Confirm Present
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    onClick={() => handleConfirmCandidate(cand.id, "ABSENT")}
                    className="px-2.5 py-1 text-[11px]"
                  >
                    Absent
                  </ActionButton>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    placeholder="Seat"
                    value={reassignSeatByCand[cand.id] ?? ""}
                    onChange={(e) =>
                      setReassignSeatByCand((prev) => ({ ...prev, [cand.id]: e.target.value }))
                    }
                    className="w-16 rounded border border-[#27272A] bg-[#09090B] px-2 py-1 font-mono text-[11px] text-[#FAFAFA]"
                  />
                  <ActionButton
                    variant="secondary"
                    onClick={() => handleReassignSeat(cand.id)}
                    className="px-2.5 py-1 text-[11px]"
                  >
                    Reassign
                  </ActionButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel
        title={`50-Workstation inventory (${workstations.length})`}
        subtitle="Each seat holds an independent device credential (never shared across all 50 PCs)."
      >
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-[#27272A] font-mono text-[11px] text-[#71717A]">
                <th className="py-2 pr-3">Seat</th>
                <th className="py-2 pr-3">Workstation Code</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Assigned Candidate</th>
                <th className="py-2 pr-3">Key Ver</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]/60 font-mono">
              {workstations.map((w) => (
                <tr key={w.id}>
                  <td className="py-2 pr-3">#{w.seatNumber}</td>
                  <td className="py-2 pr-3 text-[#FAFAFA]">{w.code}</td>
                  <td className="py-2 pr-3">
                    <StatusPill
                      tone={
                        w.operationalStatus === "SUBMITTED" || w.operationalStatus === "IN_PROGRESS"
                          ? "success"
                          : w.operationalStatus === "ERROR" || w.operationalStatus === "DISCONNECTED"
                          ? "danger"
                          : "neutral"
                      }
                      label={w.operationalStatus}
                    />
                  </td>
                  <td className="py-2 pr-3 text-[#A1A1AA]">
                    {w.candidate ? `${w.candidate.rollNumber} · ${w.candidate.fullName}` : "Unassigned"}
                  </td>
                  <td className="py-2 pr-3">v{w.credentialVersion}</td>
                  <td className="py-2">
                    <ActionButton
                      variant="secondary"
                      onClick={() => handleRotateWorkstation(w.id)}
                      className="px-2 py-1 text-[11px]"
                    >
                      Rotate secret
                    </ActionButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Local centre runtime synchronisation"
        subtitle="Upload exported SyncBundle JSON once external internet returns; conflicts are flagged rather than silently overwritten."
      >
        <div className="space-y-4">
          <label className="block text-sm" htmlFor="centre-sync-batch">
            Exported centre sync batch
          </label>
          <input
            id="centre-sync-batch"
            type="file"
            accept=".json,application/json"
            className="block w-full text-sm text-zinc-300 file:mr-3 file:rounded file:border-0 file:bg-zinc-800 file:px-3 file:py-2 file:text-zinc-100"
            disabled={syncUploadPending}
            onChange={(event) => {
              setSyncFile(event.target.files?.[0] ?? null);
              event.target.value = "";
            }}
          />
          {syncFile && <p className="text-sm text-zinc-400">{syncFile.name}</p>}
          <ActionButton variant="primary" onClick={handleUploadSync} disabled={!selectedExamId || !syncFile || syncUploadPending}>
            {syncUploadPending ? "Reconciling…" : "Upload and reconcile submissions"}
          </ActionButton>

          {syncRecords.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[#27272A] font-mono text-[11px]">
              {syncRecords.map((sr) => (
                <div key={sr.id} className="rounded border border-[#27272A] bg-[#09090B] p-2.5 flex justify-between gap-2">
                  <span>
                    {sr.batchId} · accepted {sr.acceptedCount} · dup {sr.duplicateCount} · conflicts {sr.conflictCount}
                  </span>
                  <StatusPill tone={sr.conflictCount > 0 ? "danger" : "success"} label={sr.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
