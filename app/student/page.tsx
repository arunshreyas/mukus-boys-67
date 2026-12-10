"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  EmptyState,
  FeedbackBanner,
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
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [enrollments, setEnrollments] = useState<EnrolledExam[]>([]);
  const [available, setAvailable] = useState<AvailableExam[]>([]);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [meRes, enrRes, avRes, anRes] = await Promise.all([
        fetch("/api/v1/students/me"),
        fetch("/api/v1/students/me/exams?filter=upcoming"),
        fetch("/api/v1/exams/available?openOnly=true&page=1&pageSize=5"),
        fetch("/api/v1/students/me/analytics/overview"),
      ]);

      if (meRes.ok) {
        const d = await meRes.json();
        setProfile(d.profile ?? null);
      }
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
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadDashboard(), 0);
    return () => clearTimeout(t);
  }, [loadDashboard]);

  const nextExam = enrollments[0] ?? null;

  return (
    <div className="space-y-8">
      <PageHeader
        badge={profile ? `Reg ${profile.registrationCode}` : "Candidate workspace"}
        title={profile ? `Welcome, ${profile.fullName}` : "Candidate examination portal"}
        description="View your upcoming examinations, waiting-room readiness, admit cards, and published scores."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/student/exams"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[13px] font-medium text-[#FAFAFA]"
            >
              Browse examinations
            </Link>
            <Link
              href="/student/exam"
              className="rounded-md bg-[#FAFAFA] px-3.5 py-2 text-[13px] font-medium text-[#09090B]"
            >
              Open exam room
            </Link>
          </div>
        }
      />

      {!loading && (!profile || !profile.profileCompleted) && (
        <FeedbackBanner
          tone="info"
          message="Complete your candidate profile before registering for upcoming examinations."
        />
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricTile label="Upcoming Exams" value={enrollments.length} hint="Active enrolments" />
        <MetricTile
          label="Completed"
          value={overview?.completedExaminations ?? 0}
          hint="Published evaluations"
        />
        <MetricTile
          label="Average Score"
          value={overview?.averagePercentage !== null && overview?.averagePercentage !== undefined ? `${overview.averagePercentage}%` : "—"}
          hint="Verified results"
        />
        <MetricTile
          label="Peak Score"
          value={overview?.highestPercentage !== null && overview?.highestPercentage !== undefined ? `${overview.highestPercentage}%` : "—"}
          hint="Highest percentile"
        />
      </div>

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <Panel
            title="Next scheduled examination"
            subtitle="Authorised paper access opens only after trustee quorum and trusted-time verification at release."
            className="lg:col-span-2"
          >
            {!nextExam ? (
              <EmptyState
                title="No upcoming examination enrolled"
                description="Browse available examinations to register for an open assessment cycle."
              />
            ) : (
              <div className="rounded-lg border border-[#27272A] bg-[#09090B] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[17px] font-semibold text-[#FAFAFA]">
                      {nextExam.exam.name}
                    </div>
                    <div className="font-mono text-[12px] text-[#A1A1AA] mt-1">
                      Starts {nextExam.exam.startTime.slice(0, 19).replace("T", " ")} UTC · {nextExam.exam.durationMinutes} mins · {nextExam.exam.questionCount} MCQs
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <StatusPill label={nextExam.deliveryMode} />
                    <StatusPill
                      tone={
                        nextExam.exam.status === "RELEASED" || nextExam.exam.status === "IN_PROGRESS"
                          ? "success"
                          : "warning"
                      }
                      label={nextExam.exam.status}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[12px] font-mono border-t border-[#27272A] pt-3">
                  <div>
                    <div className="text-[#71717A]">ASSIGNED CENTRE</div>
                    <div className="text-[#FAFAFA]">
                      {nextExam.centre ? `${nextExam.centre.code} · ${nextExam.centre.name}` : "Pending allocation"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#71717A]">ADMISSION REF</div>
                    <div className="text-[#FAFAFA]">{nextExam.admissionRef ?? "—"}</div>
                  </div>
                  <div>
                    <div className="text-[#71717A]">ATTEMPT</div>
                    <div className="text-[#FAFAFA]">{nextExam.attempt?.attemptStatus ?? "NOT STARTED"}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    href={`/student/exams/${nextExam.exam.id}`}
                    className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[12px] font-medium text-[#FAFAFA]"
                  >
                    Details &amp; admit card
                  </Link>
                  {nextExam.deliveryMode === "DIGITAL" &&
                  (nextExam.exam.status === "RELEASED" || nextExam.exam.status === "IN_PROGRESS") ? (
                    <Link
                      href={`/student/exam?examId=${nextExam.exam.id}`}
                      className="rounded-md bg-[#FAFAFA] px-3.5 py-2 text-[12px] font-semibold text-[#09090B]"
                    >
                      {nextExam.attempt?.attemptStatus === "IN_PROGRESS"
                        ? "Resume examination"
                        : "Enter waiting room"}
                    </Link>
                  ) : (
                    <span className="font-mono text-[11px] text-[#71717A]">
                      {nextExam.deliveryMode === "PHYSICAL"
                        ? "Physical centre session — present admit card at assigned hall."
                        : `Waiting room opens upon authorised release (currently ${nextExam.exam.status}).`}
                    </span>
                  )}
                </div>
              </div>
            )}
          </Panel>

          <Panel title="Quick links & open calls">
            <div className="space-y-3">
              {!profile?.profileCompleted && (
                <Link
                  href="/student/profile"
                  className="block rounded border border-[#F59E0B]/40 bg-[#09090B] p-3 text-[12px] text-[#FCD34D]"
                >
                  Complete candidate profile →
                </Link>
              )}
              {available.length === 0 ? (
                <p className="text-[12px] text-[#71717A]">
                  No new registrations are currently open. Check Examinations for all scheduled cycles.
                </p>
              ) : (
                available.map((ex) => (
                  <Link
                    key={ex.id}
                    href={`/student/exams/${ex.id}`}
                    className="block rounded border border-[#27272A] bg-[#09090B] p-3 hover:border-[#3F3F46]"
                  >
                    <div className="text-[13px] font-medium text-[#FAFAFA]">{ex.name}</div>
                    <div className="font-mono text-[11px] text-[#71717A] mt-0.5">
                      {ex.questionCount} MCQs · {ex.durationMinutes} mins · {ex.enrollment ? "Enrolled" : "Open"}
                    </div>
                  </Link>
                ))
              )}
              <Link
                href="/student/results"
                className="block rounded border border-[#27272A] bg-[#18181B] px-3 py-2 text-center text-[12px] font-medium text-[#FAFAFA]"
              >
                View results &amp; history
              </Link>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
