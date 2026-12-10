"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  PageHeader,
  Panel,
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/ui/Primitives";

interface ExamDetail {
  id: string;
  name: string;
  description: string | null;
  deliveryMode: "PHYSICAL" | "DIGITAL";
  status: string;
  releaseTime: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  questionCount: number;
  questionsPerTopic: number;
  maxQuestionsPerSetter: number;
  fairnessThreshold: number;
  requiredTrusteeApprovals: number;
  _count?: { examCentres: number; papers: number };
}

const LIFECYCLE_ORDER = [
  "DRAFT",
  "SCHEDULED",
  "GENERATING",
  "GENERATED",
  "VALIDATING",
  "VALIDATED",
  "FROZEN",
  "ENCRYPTED",
  "DISTRIBUTED",
  "RELEASED",
  "CLOSED",
] as const;

function toLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function TrusteeExamsPage() {
  const [exams, setExams] = useState<ExamDetail[]>([]);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [timeZoneLabel] = useState(() =>
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "Local"
  );
  const [releaseLocal, setReleaseLocal] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 4 * 3600_000))
  );
  const [reportingLocal, setReportingLocal] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 4.25 * 3600_000))
  );
  const [startLocal, setStartLocal] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 4.5 * 3600_000))
  );
  const [endLocal, setEndLocal] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 7.5 * 3600_000))
  );
  const [durationMinutes, setDurationMinutes] = useState("180");
  const [instructions, setInstructions] = useState("");

  const loadExams = useCallback(async () => {
    const res = await fetch("/api/v1/exams");
    if (res.ok) {
      const d = await res.json();
      setExams(d.items ?? []);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadExams(), 0);
    return () => clearTimeout(t);
  }, [loadExams]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const releaseDate = new Date(releaseLocal);
    const reportingDate = new Date(reportingLocal);
    const startDate = new Date(startLocal);
    const endDate = new Date(endLocal);
    const duration = Number(durationMinutes);

    if (
      Number.isNaN(releaseDate.getTime()) ||
      Number.isNaN(reportingDate.getTime()) ||
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime())
    ) {
      setFeedback({ tone: "error", message: "Please enter valid local release, reporting, start, and end date/times." });
      return;
    }
    if (reportingDate.getTime() > startDate.getTime()) {
      setFeedback({ tone: "error", message: "Candidate reporting time must be earlier than or equal to start time." });
      return;
    }
    if (releaseDate.getTime() > startDate.getTime()) {
      setFeedback({ tone: "error", message: "Release time must be earlier than or equal to sitting start time." });
      return;
    }
    if (endDate.getTime() <= startDate.getTime()) {
      setFeedback({ tone: "error", message: "Sitting end time must be after sitting start time." });
      return;
    }
    const windowMins = (endDate.getTime() - startDate.getTime()) / 60_000;
    if (windowMins < duration) {
      setFeedback({
        tone: "error",
        message: `Sitting window (${Math.round(windowMins)} min) must be at least exam duration (${duration} min).`,
      });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/v1/exams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          instructions: instructions.trim() || undefined,
          deliveryMode: "DIGITAL",
          reportingTime: reportingDate.toISOString(),
          releaseTime: releaseDate.toISOString(),
          startTime: startDate.toISOString(),
          endTime: endDate.toISOString(),
          durationMinutes: duration,
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? "Failed to create exam" });
        return;
      }
      setName("");
      setDescription("");
      setInstructions("");
      setFeedback({
        tone: "success",
        message: `National examination scheduled (${d.id}) with ${d.assignedCentresCount ?? 500} centres. Automated preparation queued for T - 3h.`,
      });
      await loadExams();
    } finally {
      setBusy(false);
    }
  }

  async function assign500Centres(examId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${examId}/centres`, { method: "POST" });
      const d = await res.json().catch(() => null);
      if (!res.ok) setFeedback({ tone: "error", message: d?.error?.message ?? "Centre assignment failed" });
      else {
        setFeedback({ tone: "success", message: `Assigned ${d.totalActiveCentres} centres (${d.assignedAdded} new).` });
        await loadExams();
      }
    } finally {
      setBusy(false);
    }
  }

  async function scheduleGeneration(examId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${examId}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) setFeedback({ tone: "error", message: d?.error?.message ?? "Schedule failed" });
      else {
        setFeedback({ tone: "success", message: `Generation job scheduled (${d.job?.id ?? "OK"}).` });
        await loadExams();
      }
    } finally {
      setBusy(false);
    }
  }

  async function cancelExam(examId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${examId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by trustee via control centre" }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) setFeedback({ tone: "error", message: d?.error?.message ?? "Cancel failed" });
      else {
        setFeedback({ tone: "success", message: `Examination ${examId} cancelled and audited.` });
        await loadExams();
      }
    } finally {
      setBusy(false);
    }
  }

  const groupedByDate = exams.reduce<Record<string, ExamDetail[]>>((acc, ex) => {
    const day = ex.startTime.slice(0, 10);
    acc[day] = acc[day] ? [...acc[day], ex] : [ex];
    return acc;
  }, {});

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Lifecycle & scheduling"
        title="National examination management"
        description="Schedule one unified examination across all 500 centres (90 questions · 9/topic · <=6/setter · spread <=0.5). Connected (400) and disconnected (100) centres share the same paper batch, commitment, and release gate."
        actions={
          <div className="flex gap-2">
            <ActionButton
              variant={viewMode === "list" ? "primary" : "secondary"}
              onClick={() => setViewMode("list")}
            >
              List view
            </ActionButton>
            <ActionButton
              variant={viewMode === "calendar" ? "primary" : "secondary"}
              onClick={() => setViewMode("calendar")}
            >
              Schedule calendar
            </ActionButton>
          </div>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <Panel
        title="Schedule national examination"
        subtitle={`One national computer examination across all 500 centres (50 workstations/centre · 25,000 seats). Inputs use ${timeZoneLabel} and convert to UTC.`}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <FieldLabel htmlFor="ex-name">Examination name</FieldLabel>
              <TextInput
                id="ex-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="National Entrance Examination 2026"
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="ex-capacity">Fixed centre capacity</FieldLabel>
              <TextInput
                id="ex-capacity"
                value="500 centres × 50 PCs = 25,000 seats"
                readOnly
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <FieldLabel htmlFor="ex-rel">Authorised release ({timeZoneLabel})</FieldLabel>
              <TextInput
                id="ex-rel"
                type="datetime-local"
                value={releaseLocal}
                onChange={(e) => setReleaseLocal(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="ex-rep">Candidate reporting ({timeZoneLabel})</FieldLabel>
              <TextInput
                id="ex-rep"
                type="datetime-local"
                value={reportingLocal}
                onChange={(e) => setReportingLocal(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="ex-start">Sitting start ({timeZoneLabel})</FieldLabel>
              <TextInput
                id="ex-start"
                type="datetime-local"
                value={startLocal}
                onChange={(e) => setStartLocal(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="ex-end">Sitting end ({timeZoneLabel})</FieldLabel>
              <TextInput
                id="ex-end"
                type="datetime-local"
                value={endLocal}
                onChange={(e) => setEndLocal(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="ex-dur">Duration (minutes)</FieldLabel>
              <TextInput
                id="ex-dur"
                type="number"
                min={30}
                max={360}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="ex-inst">Examination instructions (optional)</FieldLabel>
            <TextArea
              id="ex-inst"
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Candidates must report to their assigned centre workstation 15 minutes before start."
            />
          </div>

          <div>
            <FieldLabel htmlFor="ex-desc">Description / operational notes</FieldLabel>
            <TextArea
              id="ex-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional administrative description..."
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27272A] pt-3">
            <span className="font-mono text-[11px] text-[#71717A]">
              Fixed policy: 90 questions · 9/topic · max 6/setter · fairness &le; 0.5 · 3-of-5 trustees
            </span>
            <ActionButton type="submit" variant="primary" disabled={busy}>
              Create examination
            </ActionButton>
          </div>
        </form>
      </Panel>

      {exams.length === 0 ? (
        <EmptyState
          title="No examinations scheduled"
          description="Create an examination above to initiate paper generation."
        />
      ) : viewMode === "calendar" ? (
        <div className="space-y-4">
          {Object.entries(groupedByDate)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([day, list]) => (
              <Panel key={day} title={`Schedule date · ${day}`}>
                <div className="divide-y divide-[#27272A]">
                  {list.map((ex) => (
                    <div key={ex.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-[#FAFAFA]">{ex.name}</div>
                        <div className="font-mono text-[11px] text-[#71717A]">
                          Release {ex.releaseTime.slice(11, 16)} UTC · Exam{" "}
                          {ex.startTime.slice(11, 16)}–{ex.endTime.slice(11, 16)} UTC · {ex.deliveryMode}
                        </div>
                      </div>
                      <StatusPill label={ex.status} />
                    </div>
                  ))}
                </div>
              </Panel>
            ))}
        </div>
      ) : (
        <div className="space-y-4">
          {exams.map((ex) => {
            const currentIdx = LIFECYCLE_ORDER.indexOf(
              ex.status as (typeof LIFECYCLE_ORDER)[number]
            );
            return (
              <Panel
                key={ex.id}
                title={ex.name}
                subtitle={`${ex.id} · ${ex.deliveryMode} · ${ex.durationMinutes} mins · ${ex._count?.examCentres ?? 0} assigned centres`}
                rightSlot={
                  <StatusPill
                    tone={
                      ["FROZEN", "ENCRYPTED", "DISTRIBUTED", "RELEASED"].includes(ex.status)
                        ? "success"
                        : ex.status === "FAILED" || ex.status === "CANCELLED"
                        ? "danger"
                        : "neutral"
                    }
                    label={ex.status}
                  />
                }
              >
                <div className="space-y-4">
                  {/* Lifecycle pipeline bar */}
                  <div className="flex flex-wrap gap-1.5">
                    {LIFECYCLE_ORDER.map((stage, idx) => {
                      const reached = currentIdx >= idx;
                      const current = ex.status === stage;
                      return (
                        <span
                          key={stage}
                          className={`px-2 py-0.5 rounded font-mono text-[10px] border ${
                            current
                              ? "bg-[#FAFAFA] text-[#09090B] border-[#FAFAFA] font-semibold"
                              : reached
                              ? "bg-[#18181B] text-[#FAFAFA] border-[#27272A]"
                              : "bg-[#09090B] text-[#71717A] border-[#27272A]/60"
                          }`}
                        >
                          {stage}
                        </span>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px] text-[#A1A1AA]">
                    <div>Release: {ex.releaseTime}</div>
                    <div>Start: {ex.startTime}</div>
                    <div>End: {ex.endTime}</div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {ex.status === "DRAFT" && (
                      <>
                        <ActionButton
                          variant="secondary"
                          disabled={busy}
                          onClick={() => assign500Centres(ex.id)}
                        >
                          Assign 500 centres
                        </ActionButton>
                        <ActionButton
                          variant="secondary"
                          disabled={busy}
                          onClick={() => scheduleGeneration(ex.id)}
                        >
                          Schedule generation
                        </ActionButton>
                      </>
                    )}
                    <Link
                      href={`/trustee/exams/${ex.id}`}
                      className="inline-flex items-center rounded-md border border-[#FAFAFA]/40 bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
                    >
                      Exam detail cockpit
                    </Link>
                    <Link
                      href={`/trustee/generation?examId=${ex.id}`}
                      className="inline-flex items-center rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
                    >
                      Generation &amp; Fairness
                    </Link>
                    <Link
                      href={`/trustee/release?examId=${ex.id}`}
                      className="inline-flex items-center rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
                    >
                      Distribution &amp; Release
                    </Link>
                    {!["CLOSED", "CANCELLED"].includes(ex.status) && (
                      <ActionButton
                        variant="danger"
                        disabled={busy}
                        onClick={() => cancelExam(ex.id)}
                      >
                        Cancel exam
                      </ActionButton>
                    )}
                  </div>
                </div>
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
