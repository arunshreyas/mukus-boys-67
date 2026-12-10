"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ActionButton,
  FeedbackBanner,
  FieldLabel,
  LoadingSkeleton,
  PageHeader,
  Panel,
  StatusPill,
  TextInput,
} from "@/components/ui/Primitives";

interface StudentProfileData {
  fullName: string;
  registrationCode: string;
  institution: string | null;
  academicGrade: string | null;
  profileCompleted: boolean;
}

function StudentProfileInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isOnboarding = searchParams.get("onboarding") === "1";

  const [profile, setProfile] = useState<StudentProfileData | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [regCode, setRegCode] = useState("");
  const [institution, setInstitution] = useState("");
  const [academicGrade, setAcademicGrade] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/students/me");
      if (res.ok) {
        const d = await res.json();
        setEmail(d.user?.email ?? null);
        if (d.profile) {
          setProfile(d.profile);
          setFullName(d.profile.fullName ?? "");
          setRegCode(d.profile.registrationCode ?? "");
          setInstitution(d.profile.institution ?? "");
          setAcademicGrade(d.profile.academicGrade ?? "");
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadProfile(), 0);
    return () => clearTimeout(t);
  }, [loadProfile]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const endpoint = profile ? "/api/v1/students/me" : "/api/v1/students/register";
      const method = profile ? "PATCH" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          profile
            ? {
                fullName: fullName.trim(),
                institution: institution.trim() || null,
                academicGrade: academicGrade.trim() || null,
              }
            : {
                fullName: fullName.trim(),
                registrationCode: regCode.trim(),
                institution: institution.trim() || undefined,
              }
        ),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? "Profile update failed" });
        return;
      }
      setFeedback({ tone: "success", message: "Candidate profile saved." });
      await loadProfile();
      if (isOnboarding || !profile) {
        router.push("/student");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge={profile?.profileCompleted ? "Candidate profile active" : "Onboarding step"}
        title={isOnboarding && !profile?.profileCompleted ? "Complete candidate onboarding" : "Candidate profile"}
        description="Provide your candidate name and Student ID / Roll Number to unlock examination registration and admit cards. Self-entered identifiers group examination rosters and do not substitute for official government ID checks at physical centres."
        actions={
          profile?.profileCompleted ? (
            <Link
              href="/student"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[13px] font-medium text-[#FAFAFA]"
            >
              Back to dashboard
            </Link>
          ) : undefined
        }
      />

      {isOnboarding && !profile?.profileCompleted && (
        <FeedbackBanner
          tone="info"
          message="Step 1 of 1: Enter your full name and a unique Student ID / Roll Number (e.g. STU-2026-001) to activate your candidate dashboard."
        />
      )}
      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <Panel
          title="Candidate details"
          rightSlot={
            <StatusPill
              tone={profile?.profileCompleted ? "success" : "warning"}
              label={profile?.profileCompleted ? "COMPLETE" : "ONBOARDING REQUIRED"}
            />
          }
        >
          <form onSubmit={handleSave} className="space-y-4 max-w-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <FieldLabel htmlFor="prof-name">Full name</FieldLabel>
                <TextInput
                  id="prof-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Aarav Sharma"
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="prof-reg">Student ID / Roll Number</FieldLabel>
                <TextInput
                  id="prof-reg"
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  disabled={Boolean(profile)}
                  placeholder="STU-2026-001"
                  required
                />
                <p className="mt-1 text-[11px] text-[#71717A]">
                  3–64 characters (e.g. STU-2026-001 or institutional roll number). Locked after creation.
                </p>
              </div>
              <div>
                <FieldLabel htmlFor="prof-inst">School / Institution (optional)</FieldLabel>
                <TextInput
                  id="prof-inst"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder="National Senior Secondary School"
                />
              </div>
              <div>
                <FieldLabel htmlFor="prof-grade">Grade / Track (optional)</FieldLabel>
                <TextInput
                  id="prof-grade"
                  value={academicGrade}
                  onChange={(e) => setAcademicGrade(e.target.value)}
                  placeholder="Grade 12"
                />
              </div>
            </div>
            {email && (
              <div className="font-mono text-[12px] text-[#71717A]">
                Verified Clerk Email: <span className="text-[#A1A1AA]">{email}</span>
              </div>
            )}
            <ActionButton type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving..." : profile ? "Save profile changes" : "Complete onboarding & continue"}
            </ActionButton>
          </form>
        </Panel>
      )}
    </div>
  );
}

export default function StudentProfilePage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={3} />}>
      <StudentProfileInner />
    </Suspense>
  );
}
