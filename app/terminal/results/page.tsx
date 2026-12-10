"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ActionButton,
  FeedbackBanner,
  FieldLabel,
  MetricTile,
  Panel,
  TextInput,
} from "@/components/ui/Primitives";

interface LookupResult {
  examId: string;
  examName: string;
  rollNumber: string;
  fullName: string;
  centreCode: string;
  centreName: string;
  seatNumber: number | null;
  score: number;
  maxScore: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  publishedAt: string | null;
  topicPerformances: Array<{
    topicCode: string;
    topicName: string;
    score: number;
    maxScore: number;
    correctAnswers: number;
  }>;
}

export default function CandidateResultLookupPage() {
  const [examId, setExamId] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [lookupCode, setLookupCode] = useState("");
  const [result, setResult] = useState<LookupResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    setBusy(true);
    try {
      const res = await fetch("/api/v1/results/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examId: examId.trim(), rollNumber: rollNumber.trim(), lookupCode: lookupCode.trim() }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setError(d?.error?.message ?? "Unable to verify published result");
        return;
      }
      setResult(d.result);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] px-4 md:px-6 py-10 max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.4px]">Published result verification</h1>
          <p className="text-[13px] text-[#A1A1AA]">
            Results require your Examination ID, Roll Number, and private Roster Verification Code — no Clerk account required.
          </p>
        </div>
        <Link
          href="/terminal"
          className="rounded-md border border-[#27272A] bg-[#18181B] px-3 py-1.5 text-[12px] text-[#FAFAFA]"
        >
          Back to terminal
        </Link>
      </div>

      {error && <FeedbackBanner tone="error" message={error} />}

      <Panel title="Lookup published scorecard">
        <form onSubmit={handleLookup} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <FieldLabel htmlFor="res-exam">Examination ID</FieldLabel>
            <TextInput id="res-exam" value={examId} onChange={(e) => setExamId(e.target.value)} required />
          </div>
          <div>
            <FieldLabel htmlFor="res-roll">Roll number</FieldLabel>
            <TextInput id="res-roll" value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} required />
          </div>
          <div>
            <FieldLabel htmlFor="res-code">Private lookup code</FieldLabel>
            <TextInput id="res-code" type="password" value={lookupCode} onChange={(e) => setLookupCode(e.target.value)} required />
          </div>
          <div className="md:col-span-3">
            <ActionButton type="submit" variant="primary" disabled={busy}>
              {busy ? "Verifying..." : "Verify & view published scorecard"}
            </ActionButton>
          </div>
        </form>
      </Panel>

      {result && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile label="Score" value={`${result.score}/${result.maxScore}`} hint={`${result.percentage}%`} />
            <MetricTile label="Correct" value={result.correctCount} />
            <MetricTile label="Incorrect" value={result.incorrectCount} />
            <MetricTile label="Unanswered" value={result.unansweredCount} />
          </div>
          <Panel
            title={`${result.fullName} (${result.rollNumber})`}
            subtitle={`${result.examName} · ${result.centreCode} (${result.centreName}) · Seat #${result.seatNumber ?? "—"}`}
          >
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-[12px]">
              {result.topicPerformances.map((t) => (
                <div key={t.topicCode} className="rounded border border-[#27272A] bg-[#09090B] p-2.5">
                  <div className="text-[10px] text-[#71717A]">{t.topicCode}</div>
                  <div className="text-[14px] text-[#FAFAFA] font-semibold">
                    {t.score}/{t.maxScore}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
