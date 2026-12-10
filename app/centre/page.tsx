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

interface CentreStudent {
  id: string;
  deliveryMode: string;
  enrollmentStatus: string;
  admissionRef: string | null;
  attendanceStatus: string | null;
  student: {
    name: string;
    studentProfile: { registrationCode: string } | null;
  };
}

interface PhysicalCounts {
  expectedAttendance: number;
  requiredCopies: number;
  reserveCopiesPolicy: number;
  cancelledCount: number;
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
  const [students, setStudents] = useState<CentreStudent[]>([]);
  const [counts, setCounts] = useState<PhysicalCounts | null>(null);
  const [pkgMeta, setPkgMeta] = useState<PackageMeta | null>(null);
  const [distStatus, setDistStatus] = useState<string | null>(null);
  const [issuedCompactPayload, setIssuedCompactPayload] = useState<string | null>(null);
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
        const list = d?.items ?? d?.exams ?? [];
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

    const [stRes, pkgRes] = await Promise.all([
      fetch(`/api/v1/centres/me/exams/${examId}/students`),
      fetch(`/api/v1/centres/me/package/${examId}`),
    ]);
    if (stRes.ok) {
      const d = await stRes.json();
      setStudents(d.students ?? []);
      setCounts(d.physicalCounts ?? null);
    }
    if (pkgRes.ok) {
      const p = await pkgRes.json();
      setPkgMeta(p.package ?? null);
      setDistStatus(p.distribution?.status ?? null);
    }
  }, []);

  useEffect(() => {
    if (!selectedExamId) return;
    const timer = setTimeout(() => {
      void loadCentreExamData(selectedExamId);
    }, 0);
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
      setFeedback({ tone: "success", message: "Centre connectivity heartbeat recorded." });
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

  async function handleMarkAttendance(enrollmentId: string, attendanceStatus: "PRESENT" | "ABSENT") {
    if (!selectedExamId) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/centres/me/exams/${selectedExamId}/attendance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: [{ enrollmentId, attendanceStatus }] }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => null);
      setFeedback({ tone: "error", message: d?.error?.message ?? "Attendance failed" });
      return;
    }
    setFeedback({ tone: "success", message: `Marked ${attendanceStatus}.` });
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
      message: `Authorised release payload issued (${d.release?.metrics?.totalTransmittedBytes ?? "≤200"} bytes).`,
    });
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge={
          centre
            ? `${centre.code} · ${centre.effectiveConnectivityStatus ?? centre.connectivityStatus}${centre.connectivitySource ? ` (${centre.connectivitySource})` : ""}`
            : "Centre console"
        }
        title={centre ? centre.name : "Examination centre operations"}
        description="Participate in the unified national examination regardless of centre connectivity: pre-download encrypted packages before cutoff, verify print allocations, and unlock at T via API (connected) or ≤200-byte offline token."
        actions={
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="secondary" onClick={handleHeartbeat}>
              Send heartbeat
            </ActionButton>
            <Link
              href={selectedExamId ? `/centre/offline?examId=${selectedExamId}` : "/centre/offline"}
              className="inline-flex items-center justify-center rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B] hover:opacity-90"
            >
              Offline unlock &amp; print
            </Link>
          </div>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricTile
          label="Centre Code"
          value={centre?.code ?? "—"}
          hint={centre?.registeredLocation ?? "Assigned centre"}
        />
        <MetricTile
          label="Expected Attendance"
          value={counts?.expectedAttendance ?? 0}
          hint="Physical mode candidates"
        />
        <MetricTile
          label="Required Paper Copies"
          value={counts?.requiredCopies ?? 0}
          hint={`Reserve policy: +${counts?.reserveCopiesPolicy ?? 0}`}
        />
        <MetricTile
          label="Credential Version"
          value={centre ? `v${centre.keyVersion}` : "—"}
          hint="X25519 centre key"
        />
      </div>

      <Panel
        title="Examination package & release readiness"
        subtitle="Encrypted packages contain zero answer keys and cannot open until 3-of-5 trustee approvals + TTA authorisation at T."
        rightSlot={
          <div className="flex flex-wrap gap-2">
            {pkgMeta && distStatus !== "VERIFIED" && (
              <ActionButton variant="secondary" onClick={handleAcknowledgePackage}>
                Acknowledge checksum
              </ActionButton>
            )}
            <ActionButton
              variant="primary"
              disabled={!selectedExamId}
              onClick={() =>
                handleRequestRelease(
                  (centre?.effectiveConnectivityStatus ?? centre?.connectivityStatus) === "OFFLINE"
                    ? "OFFLINE_SMS_COMPACT"
                    : "ONLINE_API"
                )
              }
            >
              Request release ({(centre?.effectiveConnectivityStatus ?? centre?.connectivityStatus) === "OFFLINE" ? "Offline ≤200B SMS" : "Online API"})
            </ActionButton>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="max-w-md">
            <FieldLabel htmlFor="centre-exam">Assigned examination</FieldLabel>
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
                  label={`DELIVERY: ${distStatus ?? "AVAILABLE"}`}
                />
              </div>
              <div className="text-[#71717A] break-all">
                Manifest SHA-256: {pkgMeta.manifestHash}
              </div>
            </div>
          ) : (
            <div className="text-[13px] text-[#A1A1AA]">
              Encrypted package is not yet available for your centre on this examination.
            </div>
          )}

          {issuedCompactPayload && (
            <div className="rounded border border-[#22C55E]/40 bg-[#09090B] p-3 font-mono text-[12px] space-y-1">
              <div className="text-[#86EFAC]">Compact Release Payload (≤200 bytes):</div>
              <div className="break-all text-[#FAFAFA]">{issuedCompactPayload}</div>
            </div>
          )}
        </div>
      </Panel>

      <Panel
        title="Allocated candidates & attendance"
        subtitle="Scoped strictly to candidates assigned to your centre."
        rightSlot={
          <Link
            href={selectedExamId ? `/centre/results?examId=${selectedExamId}` : "/centre/results"}
            className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
          >
            Physical CSV results &rarr;
          </Link>
        }
      >
        {students.length === 0 ? (
          <EmptyState
            title="No candidates allocated"
            description="Enrolled candidates assigned to this centre will appear here."
          />
        ) : (
          <div className="divide-y divide-[#27272A]">
            {students.map((st) => (
              <div key={st.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-medium text-[#FAFAFA]">
                    {st.student.name}
                  </div>
                  <div className="font-mono text-[11px] text-[#71717A]">
                    {st.student.studentProfile?.registrationCode ?? "—"} · {st.deliveryMode} ·{" "}
                    {st.admissionRef ?? "Pending ref"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusPill
                    tone={st.attendanceStatus === "PRESENT" ? "success" : "neutral"}
                    label={st.attendanceStatus ?? st.enrollmentStatus}
                  />
                  <ActionButton
                    variant="secondary"
                    onClick={() => handleMarkAttendance(st.id, "PRESENT")}
                    className="px-2 py-1 text-[11px]"
                  >
                    Present
                  </ActionButton>
                  <ActionButton
                    variant="secondary"
                    onClick={() => handleMarkAttendance(st.id, "ABSENT")}
                    className="px-2 py-1 text-[11px]"
                  >
                    Absent
                  </ActionButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
