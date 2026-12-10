"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  EmptyState,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/ui/Primitives";

interface StudentProfile {
  fullName: string;
  registrationCode: string;
  institution: string | null;
  academicGrade: string | null;
  profileCompleted: boolean;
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
    endTime: string;
    durationMinutes: number;
    questionCount: number;
    status: string;
  };
  attempt?: {
    id: string;
    attemptStatus: string;
  } | null;
  result?: {
    id: string;
    score: number;
    maxScore: number;
    percentage: number | null;
  } | null;
}

interface AnalyticsOverview {
  completedExaminations: number;
  averagePercentage: number | null;
  highestPercentage: number | null;
}

interface AvailableExam {
  id: string;
  name: string;
  durationMinutes: number;
  questionCount: number;
  startTime: string;
  registrationOpen: boolean;
  enrollment: { id: string; enrollmentStatus: string } | null;
}

export default function StudentDashboardPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [enrollments, setEnrollments] = useState<EnrolledExam[]>([]);
  const [available, setAvailable] = useState<AvailableExam[]>([]);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const meRes = await fetch("/api/v1/students/me");
      if (meRes.ok) {
        const d = await meRes.json();
        if (!d.profile || !d.profile.profileCompleted) {
          router.replace("/student/profile?onboarding=1");
          return;
        }
        setProfile(d.profile);
      }

      const [enrRes, avRes, anRes] = await Promise.all([
        fetch("/api/v1/students/me/exams?filter=all"),
        fetch("/api/v1/exams/available?openOnly=true&page=1&pageSize=6"),
        fetch("/api/v1/students/me/analytics/overview"),
      ]);

      if (enrRes.ok) {
        const d = await enrRes.json();
        setEnrollments(d.enrollments ?? []);
      }
      if (avRes.ok) {
        const d = await avRes.json();
        setAvailable(d.items ?? []);
      }
      if (anRes.ok) {
        const d = await anRes.json();
        setOverview(d.overview ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const t = setTimeout(() => void loadDashboard(), 0);
    return () => clearTimeout(t);
  }, [loadDashboard]);

  const activeEnrolments = enrollments.filter(
    (e) =>
      e.enrollmentStatus !== "CANCELLED" &&
      ["RELEASED", "IN_PROGRESS"].includes(e.exam.status)
  );
  const awaitingRelease = enrollments.filter(
    (e) =>
      e.enrollmentStatus !== "CANCELLED" &&
      !["RELEASED", "IN_PROGRESS", "CLOSED", "CANCELLED"].includes(e.exam.status)
  );
  const completedExams = enrollments.filter(
    (e) =>
      e.attempt?.attemptStatus === "SUBMITTED" ||
      e.attempt?.attemptStatus === "AUTO_SUBMITTED" ||
      e.enrollmentStatus === "COMPLETED" ||
      e.exam.status === "CLOSED"
  );
  const openUnregistered = available.filter((a) => !a.enrollment);
  const nextExam = activeEnrolments[0] ?? awaitingRelease[0] ?? null;

  return (
    <div className="space-y-8">
      <PageHeader
        badge={profile ? `Roll ${profile.registrationCode}` : "Candidate workspace"}
        title={profile ? `Welcome, ${profile.fullName}` : "Candidate examination portal"}
        description="Track active and upcoming examinations, review admit cards, and view published scores."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/student/exams"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[13px] font-medium text-[#FAFAFA]"
            >
              Browse examinations
            </Link>
            {activeEnrolments[0] && (
              <Link
                href={`/student/exam?examId=${activeEnrolments[0].exam.id}`}
                className="rounded-md bg-[#FAFAFA] px-3.5 py-2 text-[13px] font-medium text-[#09090B]"
              >
                Enter active exam
              </Link>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="Active Now"
          value={activeEnrolments.length}
          hint="Authorised for entry"
        />
        <MetricTile
          label="Awaiting Release"
          value={awaitingRelease.length}
          hint="Enrolled · scheduled"
        />
        <MetricTile
          label="Open Calls"
          value={openUnregistered.length}
          hint="Accepting registration"
        />
        <MetricTile
          label="Published Results"
          value={overview?.completedExaminations ?? 0}
          hint={
            overview?.averagePercentage !== null && overview?.averagePercentage !== undefined
              ? `Avg ${overview.averagePercentage}%`
              : "No released scores yet"
          }
        />
      </div>

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <Panel
            title={activeEnrolments[0] ? "Active examination" : "Next upcoming examination"}
            subtitle="Papers unlock only after scheduled release time and official approval."
            className="lg:col-span-2"
          >
            {!nextExam ? (
              <div className="space-y-4">
                <EmptyState
                  title="No upcoming examination enrolled"
                  description="Browse available examinations to choose digital or physical centre delivery."
                />
                <Link
                  href="/student/exams"
                  className="inline-flex rounded-md bg-[#FAFAFA] px-4 py-2 text-[12px] font-semibold text-[#09090B]"
                >
                  Browse examinations
                </Link>
              </div>
            ) : (
              <div className="rounded-lg border border-[#27272A] bg-[#09090B] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[17px] font-semibold text-[#FAFAFA]">
                      {nextExam.exam.name}
                    </div>
                    <div className="text-[12px] text-[#A1A1AA] mt-1">
                      Scheduled{" "}
                      {new Date(nextExam.exam.startTime).toLocaleString()} ·{" "}
                      {nextExam.exam.durationMinutes} mins · {nextExam.exam.questionCount} questions
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <StatusPill label={nextExam.deliveryMode} />
                    <StatusPill
                      tone={
                        ["RELEASED", "IN_PROGRESS"].includes(nextExam.exam.status)
                          ? "success"
                          : "warning"
                      }
                      label={
                        ["RELEASED", "IN_PROGRESS"].includes(nextExam.exam.status)
                          ? "READY"
                          : "AWAITING RELEASE"
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px] border-t border-[#27272A] pt-3">
                  <div>
                    <div className="font-mono text-[10px] text-[#71717A]">ASSIGNED CENTRE</div>
                    <div className="text-[#FAFAFA] mt-0.5">
                      {nextExam.centre ? `${nextExam.centre.code} · ${nextExam.centre.name}` : "Pending allocation"}
                    </div>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] text-[#71717A]">ADMIT CARD REF</div>
                    <div className="font-mono text-[#FAFAFA] mt-0.5">{nextExam.admissionRef ?? "—"}</div>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] text-[#71717A]">ATTEMPT STATUS</div>
                    <div className="text-[#FAFAFA] mt-0.5">{nextExam.attempt?.attemptStatus ?? "Not started"}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    href={`/student/exams/${nextExam.exam.id}`}
                    className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[12px] font-medium text-[#FAFAFA]"
                  >
                    Admit card &amp; instructions
                  </Link>
                  {nextExam.deliveryMode === "DIGITAL" &&
                  ["RELEASED", "IN_PROGRESS"].includes(nextExam.exam.status) ? (
                    <Link
                      href={`/student/exam?examId=${nextExam.exam.id}`}
                      className="rounded-md bg-[#FAFAFA] px-3.5 py-2 text-[12px] font-semibold text-[#09090B]"
                    >
                      {nextExam.attempt?.attemptStatus === "IN_PROGRESS"
                        ? "Resume examination"
                        : "Enter waiting room"}
                    </Link>
                  ) : (
                    <span className="text-[12px] text-[#A1A1AA]">
                      {nextExam.deliveryMode === "PHYSICAL"
                        ? "Physical sitting — bring your admit card to your assigned centre."
                        : "Waiting room unlocks automatically at the scheduled release time."}
                    </span>
                  )}
                </div>
              </div>
            )}
          </Panel>

          <Panel title="Available & recent" subtitle="Quick navigation">
            <div className="space-y-3">
              {openUnregistered.length === 0 ? (
                <p className="text-[12px] text-[#71717A]">
                  All open examinations have been reviewed or enrolled.
                </p>
              ) : (
                openUnregistered.slice(0, 3).map((ex) => (
                  <Link
                    key={ex.id}
                    href={`/student/exams/${ex.id}`}
                    className="block rounded border border-[#27272A] bg-[#09090B] p-3 hover:border-[#3F3F46]"
                  >
                    <div className="text-[13px] font-medium text-[#FAFAFA]">{ex.name}</div>
                    <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                      {ex.questionCount} questions · {ex.durationMinutes} mins · Open
                    </div>
                  </Link>
                ))
              )}

              {completedExams.length > 0 && (
                <Link
                  href="/student/results"
                  className="block rounded border border-[#22C55E]/40 bg-[#09090B] p-3 text-[12px] text-[#86EFAC]"
                >
                  {completedExams.length} completed examination(s) — view results &amp; history →
                </Link>
              )}

              <Link
                href="/student/exams"
                className="block rounded border border-[#27272A] bg-[#18181B] px-3 py-2 text-center text-[12px] font-medium text-[#FAFAFA]"
              >
                All examinations
              </Link>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
