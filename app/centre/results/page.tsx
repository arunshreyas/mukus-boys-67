"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
  TextArea,
} from "@/components/ui/Primitives";

function CentreResultsContent() {
  const sp = useSearchParams();
  const initialId = sp.get("examId") ?? "";

  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [selectedExamId, setSelectedExamId] = useState(initialId);
  const [csvText, setCsvText] = useState(
    "registrationCode,examId,centreCode,score,maxScore,attendanceStatus"
  );
  const [batches, setBatches] = useState<
    Array<{ id: string; rowCount: number; validCount: number; errorCount: number; status: string; uploadedAt: string }>
  >([]);
  const [enrollments, setEnrollments] = useState<
    Array<{
      id: string;
      attendanceStatus: string | null;
      student: { name: string; studentProfile: { registrationCode: string } | null };
      result: { score: number; maxScore: number; publicationStatus: string } | null;
    }>
  >([]);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const loadResults = useCallback(async (examId: string) => {
    if (!examId) return;
    const res = await fetch(`/api/v1/centres/me/exams/${examId}/results`);
    if (res.ok) {
      const d = await res.json();
      setBatches(d.batches ?? []);
      setEnrollments(d.enrollments ?? []);
    }
  }, []);

  useEffect(() => {
    fetch("/api/v1/exams?page=1&pageSize=20")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = d?.items ?? d?.exams ?? [];
        setExams(list);
        setSelectedExamId((prev) => prev || list[0]?.id || "");
      });
  }, []);

  useEffect(() => {
    if (!selectedExamId) return;
    const t = setTimeout(() => void loadResults(selectedExamId), 0);
    return () => clearTimeout(t);
  }, [selectedExamId, loadResults]);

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
    if (!dryRun) {
      await loadResults(selectedExamId);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Physical submission"
        title="Physical examination results & batches"
        description="Submit CSV score batches for physical-mode candidates allocated to your centre. Scores stay PENDING_REVIEW until explicitly published by an administrator."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <Panel title="Select examination">
        <div className="max-w-md">
          <FieldLabel htmlFor="cr-exam">Examination</FieldLabel>
          <SelectInput
            id="cr-exam"
            value={selectedExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.status})
              </option>
            ))}
          </SelectInput>
        </div>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <Panel
          title="Physical score batch CSV import"
          subtitle="Validate CSV rows with dry-run before committing score records."
        >
          <div className="space-y-3">
            <TextArea
              rows={7}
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

        <Panel title="Uploaded batches">
          {batches.length === 0 ? (
            <EmptyState
              title="No uploaded batches"
              description="Committed CSV imports for your centre appear here."
            />
          ) : (
            <div className="space-y-2">
              {batches.map((b) => (
                <div
                  key={b.id}
                  className="rounded border border-[#27272A] bg-[#09090B] p-3 flex items-center justify-between text-[12px]"
                >
                  <div className="font-mono text-[#FAFAFA]">
                    {b.validCount}/{b.rowCount} valid · {b.errorCount} errors
                  </div>
                  <StatusPill label={b.status} />
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Physical candidates & recorded scores">
        {enrollments.length === 0 ? (
          <EmptyState
            title="No physical candidates"
            description="No PHYSICAL-mode candidates are assigned to your centre for this examination."
          />
        ) : (
          <div className="divide-y divide-[#27272A]">
            {enrollments.map((en) => (
              <div key={en.id} className="py-2.5 flex items-center justify-between gap-2 text-[12px]">
                <div>
                  <div className="text-[#FAFAFA] font-medium">{en.student.name}</div>
                  <div className="font-mono text-[11px] text-[#71717A]">
                    {en.student.studentProfile?.registrationCode ?? "—"} · Attendance:{" "}
                    {en.attendanceStatus ?? "UNMARKED"}
                  </div>
                </div>
                {en.result ? (
                  <StatusPill
                    tone={en.result.publicationStatus === "PUBLISHED" ? "success" : "warning"}
                    label={`${en.result.score}/${en.result.maxScore} · ${en.result.publicationStatus}`}
                  />
                ) : (
                  <StatusPill label="NO RESULT YET" />
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

export default function CentreResultsPage() {
  return (
    <Suspense fallback={<div className="text-[12px] font-mono text-[#71717A]">Loading centre results...</div>}>
      <CentreResultsContent />
    </Suspense>
  );
}
