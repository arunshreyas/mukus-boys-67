"use client";

import React, { useCallback, useEffect, useState } from "react";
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

export default function StudentProfilePage() {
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
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge={profile?.profileCompleted ? "Verified profile" : "Profile incomplete"}
        title="Candidate profile"
        description="Manage minimal registration details required for examination enrolment and admit cards. Sensitive government IDs or residential addresses are never collected."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <Panel
          title="Registration record"
          rightSlot={
            <StatusPill
              tone={profile?.profileCompleted ? "success" : "warning"}
              label={profile?.profileCompleted ? "COMPLETE" : "ACTION REQUIRED"}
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
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="prof-reg">Registration code</FieldLabel>
                <TextInput
                  id="prof-reg"
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  disabled={Boolean(profile)}
                  placeholder="STU-2026-001"
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="prof-inst">Institution (optional)</FieldLabel>
                <TextInput
                  id="prof-inst"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="prof-grade">Academic grade / track</FieldLabel>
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
                Linked Clerk Email: <span className="text-[#A1A1AA]">{email}</span>
              </div>
            )}
            <ActionButton type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving..." : profile ? "Save profile changes" : "Complete registration"}
            </ActionButton>
          </form>
        </Panel>
      )}
    </div>
  );
}
