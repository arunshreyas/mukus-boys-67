"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  LoadingSkeleton,
  PageHeader,
  Panel,
  StatusPill,
  TextInput,
} from "@/components/ui/Primitives";

interface AvailableExam {
  id: string;
  name: string;
  description: string | null;
  deliveryMode: string;
  durationMinutes: number;
  questionCount: number;
  maximumMarks: number;
  startTime: string;
  endTime: string;
  status: string;
  registrationOpen: boolean;
  enrollment: { id: string; enrollmentStatus: string; deliveryMode: string } | null;
}

interface EnrolledExam {
  id: string;
  deliveryMode: string;
  enrollmentStatus: string;
  admissionRef: string | null;
  centre: { code: string; name: string } | null;
  exam: {
    id: string;
    name: string;
    startTime: string;
    durationMinutes: number;
    status: string;
  };
}

export default function StudentExamsDiscoveryPage() {
  const [available, setAvailable] = useState<AvailableExam[]>([]);
  const [enrollments, setEnrollments] = useState<EnrolledExam[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [justEnrolledId, setJustEnrolledId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadExams = useCallback(async () => {
    setLoading(true);
    try {
      const [avRes, enrRes] = await Promise.all([
        fetch("/api/v1/exams/available?page=1&pageSize=30"),
        fetch("/api/v1/students/me/exams?filter=all"),
      ]);
      if (avRes.ok) {
        const d = await avRes.json();
        setAvailable(d.items ?? []);
      }
      if (enrRes.ok) {
        const d = await enrRes.json();
        setEnrollments(d.enrollments ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadExams(), 0);
    return () => clearTimeout(t);
  }, [loadExams]);

  async function handleEnroll(examId: string, deliveryMode: "DIGITAL" | "PHYSICAL") {
    setBusyId(examId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${examId}/enroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryMode }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setJustEnrolledId(null);
        setFeedback({
          tone: "error",
          message: d?.error?.message ?? "Enrolment failed. Ensure your candidate profile is complete.",
        });
      } else {
        setJustEnrolledId(examId);
        setFeedback({
          tone: "success",
          message: `Enrolled in ${deliveryMode} mode (Admission ref: ${d.enrollment?.admissionRef ?? "issued"}).`,
        });
        await loadExams();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(enrollmentId: string) {
    setBusyId(enrollmentId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/students/me/enrollments/${enrollmentId}/cancel`, {
        method: "POST",
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? "Cancellation failed" });
      } else {
        setFeedback({ tone: "success", message: "Enrolment cancelled." });
        await loadExams();
      }
    } finally {
      setBusyId(null);
    }
  }

  const filteredAvailable = available.filter((e) =>
    !search.trim() ? true : e.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Examination directory"
        title="Examinations & enrolments"
        description="Digital mode delivers the exam inside this browser with autosave and server timing; Physical mode allocates a seat and printed question paper at your assigned examination centre."
      />

      {feedback && (
        <div className="space-y-2">
          <FeedbackBanner tone={feedback.tone} message={feedback.message} />
          {justEnrolledId && (
            <Link
              href={`/student/exams/${justEnrolledId}`}
              className="inline-flex rounded-md bg-[#FAFAFA] px-3.5 py-2 text-[12px] font-semibold text-[#09090B]"
            >
              Open examination details &amp; admit card →
            </Link>
          )}
        </div>
      )}

      <div className="max-w-md">
        <FieldLabel htmlFor="ex-search">Filter examinations</FieldLabel>
        <TextInput
          id="ex-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by examination name..."
        />
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <Panel
            title={`Available examinations (${filteredAvailable.length})`}
            subtitle="Questions remain cryptographically sealed until authorised release."
          >
            {filteredAvailable.length === 0 ? (
              <EmptyState
                title="No examinations available"
                description="Check back once administrators schedule an upcoming examination window."
              />
            ) : (
              <div className="space-y-3">
                {filteredAvailable.map((ex) => {
                  const allowDigital = ex.deliveryMode === "DIGITAL" || ex.deliveryMode === "HYBRID";
                  const allowPhysical = ex.deliveryMode === "PHYSICAL" || ex.deliveryMode === "HYBRID";
                  return (
                    <div
                      key={ex.id}
                      className="rounded-lg border border-[#27272A] bg-[#09090B] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-[14px] font-semibold text-[#FAFAFA]">{ex.name}</div>
                          <div className="font-mono text-[11px] text-[#71717A] mt-0.5">
                            {ex.questionCount} Qs ({ex.maximumMarks} marks) · {ex.durationMinutes} mins · {ex.startTime.slice(0, 16).replace("T", " ")} UTC
                          </div>
                        </div>
                        <StatusPill label={ex.deliveryMode} />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/student/exams/${ex.id}`}
                          className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FAFAFA]"
                        >
                          View details
                        </Link>
                        {ex.enrollment ? (
                          <StatusPill tone="success" label={ex.enrollment.enrollmentStatus} />
                        ) : (
                          <>
                            {allowDigital && (
                              <ActionButton
                                variant="primary"
                                disabled={!ex.registrationOpen || busyId === ex.id}
                                onClick={() => handleEnroll(ex.id, "DIGITAL")}
                                className="px-3 py-1.5 text-[12px]"
                              >
                                {ex.registrationOpen ? "Enroll Digital" : "Registration closed"}
                              </ActionButton>
                            )}
                            {allowPhysical && (
                              <ActionButton
                                variant="secondary"
                                disabled={!ex.registrationOpen || busyId === ex.id}
                                onClick={() => handleEnroll(ex.id, "PHYSICAL")}
                                className="px-3 py-1.5 text-[12px]"
                              >
                                Enroll Physical
                              </ActionButton>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          <Panel title={`My enrolments (${enrollments.length})`} subtitle="Assigned centre, admission reference, and exam status.">
            {enrollments.length === 0 ? (
              <EmptyState
                title="No active enrolments"
                description="Enroll in an available examination to receive your admit card and centre allocation."
              />
            ) : (
              <div className="space-y-3">
                {enrollments.map((enr) => (
                  <div
                    key={enr.id}
                    className="rounded-lg border border-[#27272A] bg-[#09090B] p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-[14px] font-semibold text-[#FAFAFA]">{enr.exam.name}</div>
                        <div className="font-mono text-[11px] text-[#A1A1AA] mt-0.5">
                          {enr.deliveryMode} · Centre {enr.centre ? `${enr.centre.code} (${enr.centre.name})` : "Pending"} · Ref {enr.admissionRef ?? "—"}
                        </div>
                      </div>
                      <StatusPill
                        tone={enr.enrollmentStatus === "CANCELLED" ? "danger" : "neutral"}
                        label={enr.enrollmentStatus}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={`/student/exams/${enr.exam.id}`}
                        className="rounded-md bg-[#FAFAFA] px-3 py-1.5 text-[12px] font-medium text-[#09090B]"
                      >
                        Admit card &amp; instructions
                      </Link>
                      {!["COMPLETED", "ATTENDED", "CANCELLED"].includes(enr.enrollmentStatus) && (
                        <ActionButton
                          variant="secondary"
                          disabled={busyId === enr.id}
                          onClick={() => handleCancel(enr.id)}
                          className="px-3 py-1.5 text-[12px]"
                        >
                          Cancel enrolment
                        </ActionButton>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
