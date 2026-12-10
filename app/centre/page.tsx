"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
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
  TextArea,
} from "@/components/ui/Primitives";

interface CentreInfo {
  id: string;
  code: string;
  name: string;
  registeredLocation: string;
  connectivityStatus: string;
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

const CENTRE_NAV = [
  { href: "/centre", label: "Centre Hub" },
  { href: "/centre/offline", label: "Offline Unlock & Print" },
  { href: "/portal", label: "Portal Switcher" },
] as const;

export default function CentrePortalPage() {
  const [centre, setCentre] = useState<CentreInfo | null>(null);
  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [students, setStudents] = useState<CentreStudent[]>([]);
  const [counts, setCounts] = useState<PhysicalCounts | null>(null);
  const [csvText, setCsvText] = useState(
    "registrationCode,examId,centreCode,score,maxScore,attendanceStatus"
  );
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "info";
    message: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/v1/centres/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.centre) setCentre(d.centre);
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
    const res = await fetch(`/api/v1/centres/me/exams/${examId}/students`);
    if (res.ok) {
      const d = await res.json();
      setStudents(d.students ?? []);
      setCounts(d.physicalCounts ?? null);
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
    loadCentreExamData(selectedExamId);
  }

  async function handleCsvImport(dryRun: boolean) {
    if (!selectedExamId) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/centres/me/exams/${selectedExamId}/results/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csvText, dryRun }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "CSV import failed" });
      return;
    }
    setFeedback({
      tone: d.errorCount > 0 ? "info" : "success",
      message: dryRun
        ? `Dry-run validated: ${d.validCount} valid, ${d.errorCount} errors.`
        : `Imported ${d.persistedCount} physical results (${d.errorCount} errors). Pending ADMIN publication.`,
    });
  }

  async function handleRequestOnlineRelease() {
    if (!selectedExamId) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/exams/${selectedExamId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel: "ONLINE_API" }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Release denied" });
      return;
    }
    setFeedback({
      tone: "success",
      message: `Authorised release payload issued (${d.release.metrics.totalTransmittedBytes} bytes). Paste in Offline Unlock & Print if needed.`,
    });
  }

  return (
    <PortalShell roleLabel="CENTRE OPERATOR" navItems={CENTRE_NAV}>
      <div className="space-y-8">
        <PageHeader
          badge={centre ? `${centre.code} · ${centre.connectivityStatus}` : "Centre console"}
          title={centre ? `${centre.name}` : "Examination centre operations"}
          description="Download encrypted packages ahead of T, verify physical print allocations from live enrolments, record attendance, and submit physical scores."
          actions={
            <div className="flex flex-wrap gap-2">
              <ActionButton variant="secondary" onClick={handleHeartbeat}>
                Send heartbeat
              </ActionButton>
              <Link
                href="/centre/offline"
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
            hint={centre?.registeredLocation ?? "Sign in as CENTRE_OPERATOR"}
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
          title="Examination allocation & release"
          rightSlot={
            <ActionButton
              variant="secondary"
              disabled={!selectedExamId}
              onClick={handleRequestOnlineRelease}
            >
              Request release payload
            </ActionButton>
          }
        >
          <div className="max-w-md">
            <FieldLabel htmlFor="centre-exam">Active examination</FieldLabel>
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
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <Panel
            title="Allocated candidates & attendance"
            subtitle="Scoped strictly to your assigned examination centre."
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

          <Panel
            title="Physical score batch CSV import"
            subtitle="Submissions remain PENDING_REVIEW until explicitly published by an administrator."
          >
            <div className="space-y-3">
              <TextArea
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="font-mono text-[12px]"
              />
              <div className="flex flex-wrap gap-2">
                <ActionButton variant="secondary" onClick={() => handleCsvImport(true)}>
                  Dry-run validate CSV
                </ActionButton>
                <ActionButton variant="primary" onClick={() => handleCsvImport(false)}>
                  Upload physical results
                </ActionButton>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </PortalShell>
  );
}
