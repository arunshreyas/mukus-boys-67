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
  StatusPill,
  TextInput,
} from "@/components/ui/Primitives";

interface StudentProfile {
  fullName: string;
  registrationCode: string;
  institution: string | null;
  academicGrade: string | null;
  profileCompleted: boolean;
}

interface AvailableExam {
  id: string;
  name: string;
  deliveryMode: string;
  durationMinutes: number;
  questionCount: number;
  startTime: string;
  registrationOpen: boolean;
  enrollment: { id: string; enrollmentStatus: string } | null;
}

interface EnrolledExam {
  id: string;
  deliveryMode: string;
  enrollmentStatus: string;
  admissionRef: string | null;
  centre: { code: string; name: string } | null;
  exam: { id: string; name: string; startTime: string; status: string };
}

interface AnalyticsOverview {
  completedExaminations: number;
  averagePercentage: number | null;
  highestPercentage: number | null;
  emptyState: boolean;
}

interface TopicAnalytics {
  available: boolean;
  reason?: string;
  topics: Array<{ topicCode: string; topicName: string; percentage: number; score: number; maxScore: number }>;
}

const STUDENT_NAV = [
  { href: "/student", label: "Dashboard" },
  { href: "/student/exam", label: "Digital Exam Room" },
  { href: "/portal", label: "Portal Switcher" },
] as const;

export default function StudentPortalPage() {
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [available, setAvailable] = useState<AvailableExam[]>([]);
  const [enrollments, setEnrollments] = useState<EnrolledExam[]>([]);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [topics, setTopics] = useState<TopicAnalytics | null>(null);
  const [admission, setAdmission] = useState<Record<string, unknown> | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [fullName, setFullName] = useState("");
  const [regCode, setRegCode] = useState("");
  const [institution, setInstitution] = useState("");
  const [grade, setGrade] = useState("");

  const loadAll = useCallback(async () => {
    const [meRes, avRes, enrRes, anRes] = await Promise.all([
      fetch("/api/v1/students/me"),
      fetch("/api/v1/exams/available"),
      fetch("/api/v1/students/me/exams"),
      fetch("/api/v1/students/me/analytics/overview"),
    ]);

    if (meRes.ok) {
      const d = await meRes.json();
      if (d.profile) {
        setProfile(d.profile);
        setFullName(d.profile.fullName ?? "");
        setRegCode(d.profile.registrationCode ?? "");
        setInstitution(d.profile.institution ?? "");
        setGrade(d.profile.academicGrade ?? "");
      }
    }
    if (avRes.ok) {
      const d = await avRes.json();
      setAvailable(d.items ?? []);
    }
    if (enrRes.ok) {
      const d = await enrRes.json();
      setEnrollments(d.enrollments ?? []);
    }
    if (anRes.ok) {
      const d = await anRes.json();
      setOverview(d.overview ?? null);
      setTopics(d.topicAnalytics ?? null);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const endpoint = profile ? "/api/v1/students/me" : "/api/v1/students/register";
    const method = profile ? "PATCH" : "POST";
    const payload = profile
      ? { fullName, institution: institution || null, academicGrade: grade || null }
      : { fullName, registrationCode: regCode, institution: institution || undefined, academicGrade: grade || undefined };

    const res = await fetch(endpoint, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Profile update failed" });
      return;
    }
    setFeedback({ tone: "success", message: "Student profile saved." });
    loadAll();
  }

  async function handleEnroll(examId: string, deliveryMode: "DIGITAL" | "PHYSICAL") {
    setFeedback(null);
    const res = await fetch(`/api/v1/exams/${examId}/enroll`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deliveryMode }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({ tone: "error", message: d?.error?.message ?? "Enrolment failed" });
      return;
    }
    setFeedback({
      tone: "success",
      message: `Enrolled (${deliveryMode}). Admission reference: ${d.enrollment.admissionRef}`,
    });
    loadAll();
  }

  async function handleViewAdmission(examId: string) {
    setFeedback(null);
    const res = await fetch(`/api/v1/students/me/exams/${examId}/admission`);
    const d = await res.json().catch(() => null);
    if (res.ok) setAdmission(d.admission);
    else setFeedback({ tone: "error", message: d?.error?.message ?? "Failed to load admit card" });
  }

  return (
    <PortalShell roleLabel="CANDIDATE" navItems={STUDENT_NAV}>
      <div className="space-y-8">
        <PageHeader
          badge={profile?.profileCompleted ? "Verified candidate" : "Registration"}
          title={profile ? `Welcome, ${profile.fullName}` : "Candidate portal"}
          description="Manage your candidate profile, register for upcoming examinations, view centre allocations and admit cards, and track published results."
          actions={
            <Link
              href="/student/exam"
              className="inline-flex items-center justify-center rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B] hover:opacity-90"
            >
              Open digital exam room
            </Link>
          }
        />

        {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <MetricTile label="Enrolments" value={enrollments.length} hint="Active & past cycles" />
          <MetricTile
            label="Completed Exams"
            value={overview?.completedExaminations ?? 0}
            hint="Published results only"
          />
          <MetricTile
            label="Average Score"
            value={overview?.averagePercentage !== null && overview?.averagePercentage !== undefined ? `${overview.averagePercentage}%` : "—"}
            hint="Normalized across cycles"
          />
          <MetricTile
            label="Highest Score"
            value={overview?.highestPercentage !== null && overview?.highestPercentage !== undefined ? `${overview.highestPercentage}%` : "—"}
            hint="Verified published peak"
          />
        </div>

        <Panel
          title="Candidate profile"
          subtitle="Registration number and full name are required before enrolling in examinations."
        >
          <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <FieldLabel htmlFor="stu-name">Full name</FieldLabel>
              <TextInput id="stu-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </div>
            <div>
              <FieldLabel htmlFor="stu-reg">Registration code</FieldLabel>
              <TextInput
                id="stu-reg"
                value={regCode}
                onChange={(e) => setRegCode(e.target.value)}
                disabled={Boolean(profile)}
                placeholder="STU-2026-001"
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="stu-inst">Institution</FieldLabel>
              <TextInput id="stu-inst" value={institution} onChange={(e) => setInstitution(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="stu-grade">Grade / Track</FieldLabel>
              <TextInput id="stu-grade" value={grade} onChange={(e) => setGrade(e.target.value)} placeholder="Grade 12" />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
              <ActionButton type="submit" variant="primary">
                {profile ? "Update profile" : "Complete registration"}
              </ActionButton>
            </div>
          </form>
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          <Panel title="Available examinations" subtitle="Select delivery mode where permitted.">
            {available.length === 0 ? (
              <EmptyState
                title="No open examinations"
                description="Scheduled examinations accepting candidate registrations will appear here."
              />
            ) : (
              <div className="divide-y divide-[#27272A]">
                {available.map((ex) => (
                  <div key={ex.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-medium text-[#FAFAFA]">{ex.name}</div>
                      <div className="font-mono text-[11px] text-[#71717A]">
                        {ex.questionCount} Qs · {ex.durationMinutes} mins · {ex.startTime.slice(0, 10)}
                      </div>
                    </div>
                    {ex.enrollment ? (
                      <StatusPill tone="success" label={ex.enrollment.enrollmentStatus} />
                    ) : (
                      <div className="flex gap-1.5">
                        <ActionButton
                          variant="primary"
                          disabled={!ex.registrationOpen}
                          onClick={() => handleEnroll(ex.id, "DIGITAL")}
                          className="px-2.5 py-1 text-[11px]"
                        >
                          Enroll Digital
                        </ActionButton>
                        <ActionButton
                          variant="secondary"
                          disabled={!ex.registrationOpen}
                          onClick={() => handleEnroll(ex.id, "PHYSICAL")}
                          className="px-2.5 py-1 text-[11px]"
                        >
                          Enroll Physical
                        </ActionButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="My enrolments & admit cards" subtitle="Non-secret admission verification records.">
            {enrollments.length === 0 ? (
              <EmptyState
                title="No enrolments yet"
                description="Register for an open examination to view your centre allocation."
              />
            ) : (
              <div className="divide-y divide-[#27272A]">
                {enrollments.map((enr) => (
                  <div key={enr.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-medium text-[#FAFAFA]">{enr.exam.name}</div>
                      <div className="font-mono text-[11px] text-[#71717A]">
                        {enr.deliveryMode} · Centre {enr.centre?.code ?? "Pending"} · {enr.admissionRef ?? "—"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill tone="neutral" label={enr.enrollmentStatus} />
                      <ActionButton
                        variant="secondary"
                        onClick={() => handleViewAdmission(enr.exam.id)}
                        className="px-2.5 py-1 text-[11px]"
                      >
                        Admit card
                      </ActionButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        {admission && (
          <Panel
            title="Examination admit card"
            rightSlot={
              <ActionButton variant="secondary" onClick={() => window.print()}>
                Print admit card
              </ActionButton>
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono text-[12px]">
              <div>
                <div className="text-[#71717A]">ADMISSION REF</div>
                <div className="text-[#FAFAFA]">{String(admission.admissionRef ?? "—")}</div>
              </div>
              <div>
                <div className="text-[#71717A]">REPORTING TIME (UTC)</div>
                <div className="text-[#FAFAFA]">{String(admission.reportingTime ?? "—")}</div>
              </div>
              <div>
                <div className="text-[#71717A]">MODE</div>
                <div className="text-[#FAFAFA]">{String(admission.deliveryMode ?? "—")}</div>
              </div>
            </div>
          </Panel>
        )}

        <Panel
          title="Topic-level performance analytics"
          subtitle="Computed exclusively from published digital examination evaluations."
        >
          {!topics || !topics.available ? (
            <EmptyState
              title="Topic breakdown unavailable"
              description={
                topics?.reason ??
                "Complete a digital examination and wait for result publication to unlock topic analytics."
              }
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {topics.topics.map((t) => (
                <div
                  key={t.topicCode}
                  className="rounded-md border border-[#27272A] bg-[#09090B] p-3 space-y-1"
                >
                  <div className="font-mono text-[11px] text-[#71717A]">{t.topicCode}</div>
                  <div className="text-[12px] font-medium text-[#FAFAFA] truncate">{t.topicName}</div>
                  <div className="font-mono text-[16px] font-semibold text-[#FAFAFA] tabular-nums">
                    {t.percentage}%
                  </div>
                  <div className="font-mono text-[11px] text-[#A1A1AA]">
                    {t.score}/{t.maxScore}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </PortalShell>
  );
}
