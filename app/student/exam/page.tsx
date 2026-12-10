"use client";

import React, { useEffect, useState } from "react";
import { QuestionRenderer } from "@/components/questions/QuestionRenderer";
import type { RenderableQuestion } from "@/services/ingestion/types";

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

interface AttemptQuestion {
  questionId: string;
  questionNumber: number;
  topicCode: string;
  topicName: string;
  subject: string;
  blocks: RenderableQuestion["blocks"];
  options: RenderableQuestion["options"];
  savedAnswer: string | null;
  markedForReview: boolean;
  revision: number;
}

export default function StudentExamTestPage() {
  const [exams, setExams] = useState<AvailableExam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [waitingRoom, setWaitingRoom] = useState<Record<string, unknown> | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<AttemptQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [deadlineIso, setDeadlineIso] = useState<string | null>(null);
  const [remainingText, setRemainingText] = useState("--:--");
  const [saveState, setSaveState] = useState("IDLE");
  const [visibilityWarning, setVisibilityWarning] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [results, setResults] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/exams/available")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.items)) {
          setExams(d.items);
          if (d.items[0] && !selectedExamId) setSelectedExamId(d.items[0].id);
        }
      })
      .catch(() => undefined);

    fetch("/api/v1/students/me/results")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.results)) setResults(d.results);
      })
      .catch(() => undefined);
  }, [selectedExamId]);

  useEffect(() => {
    if (!deadlineIso) return;
    const timer = setInterval(() => {
      const diff = Math.max(0, new Date(deadlineIso).getTime() - Date.now());
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setRemainingText(`${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`);
    }, 1000);
    return () => clearInterval(timer);
  }, [deadlineIso]);

  useEffect(() => {
    if (!attemptId) return;
    const onVis = () => {
      const eventType = document.hidden ? "VISIBILITY_HIDDEN" : "VISIBILITY_VISIBLE";
      if (!document.hidden) {
        setVisibilityWarning("Tab visibility change recorded for review.");
      }
      fetch(`/api/v1/students/me/attempts/${attemptId}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType, clientTimestamp: new Date().toISOString() }),
      }).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [attemptId]);

  async function handleEnroll(examId: string) {
    setError(null);
    const res = await fetch(`/api/v1/exams/${examId}/enroll`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deliveryMode: "DIGITAL" }),
    });
    const data = await res.json();
    if (!res.ok) setError(data?.error?.message ?? "Enrollment failed");
    else setSelectedExamId(examId);
  }

  async function handleCheckWaitingRoom() {
    setError(null);
    const res = await fetch(`/api/v1/students/me/exams/${selectedExamId}/waiting-room`);
    const data = await res.json();
    if (!res.ok) setError(data?.error?.message ?? "Waiting room check failed");
    else setWaitingRoom(data.waitingRoom);
  }

  async function handleStartExam() {
    setError(null);
    const startRes = await fetch(`/api/v1/students/me/exams/${selectedExamId}/start`, {
      method: "POST",
    });
    const startData = await startRes.json();
    if (!startRes.ok) {
      setError(startData?.error?.message ?? "Cannot start examination");
      return;
    }
    const id = startData.attempt.id as string;
    setAttemptId(id);
    const qRes = await fetch(`/api/v1/students/me/attempts/${id}/questions`);
    const qData = await qRes.json();
    if (!qRes.ok) {
      setError(qData?.error?.message ?? "Failed to load questions");
      return;
    }
    setQuestions(qData.questions ?? []);
    setDeadlineIso(qData.deadline ?? null);
  }

  async function handleSaveAnswer(
    question: AttemptQuestion,
    selectedOption: string,
    markedForReview = question.markedForReview
  ) {
    if (!attemptId) return;
    setSaveState("SAVING");
    const res = await fetch(
      `/api/v1/students/me/attempts/${attemptId}/answers/${question.questionId}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedOption,
          markedForReview,
          expectedRevision: question.revision,
        }),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      setSaveState("ERROR");
      setError(data?.error?.message ?? "Save failed");
      return;
    }
    setSaveState("SAVED");
    setQuestions((prev) =>
      prev.map((q) =>
        q.questionId === question.questionId
          ? {
              ...q,
              savedAnswer: data.answer.selectedOption || null,
              markedForReview: data.answer.markedForReview,
              revision: data.answer.revision,
            }
          : q
      )
    );
  }

  async function handleSubmit() {
    if (!attemptId) return;
    const res = await fetch(`/api/v1/students/me/attempts/${attemptId}/submit`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) setError(data?.error?.message ?? "Submission failed");
    else setReceipt(data.receipt);
  }

  const activeQ = questions[currentIdx];

  return (
    <main className="min-h-screen bg-[#09090B] p-6 text-[#FAFAFA]">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#27272A] bg-[#111113] p-5">
          <div>
            <h1 className="text-lg font-semibold">Student Digital Examination Engine</h1>
            <p className="text-xs text-[#A1A1AA]">
              Minimal Phase 4 integration test interface
            </p>
          </div>
          {attemptId && (
            <div className="flex items-center gap-4 font-mono text-xs">
              <span>TIMER: {remainingText}</span>
              <span>SAVE: {saveState}</span>
              <button
                type="button"
                onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}
                className="rounded border border-[#27272A] px-2.5 py-1 hover:bg-[#18181B]"
              >
                Fullscreen
              </button>
            </div>
          )}
        </header>

        {error && (
          <div className="rounded border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">
            {error}
          </div>
        )}
        {visibilityWarning && (
          <div className="rounded border border-amber-700 bg-amber-950/30 p-3 text-xs text-amber-300">
            {visibilityWarning}
          </div>
        )}

        {!attemptId && (
          <section className="space-y-4 rounded-lg border border-[#27272A] bg-[#111113] p-5">
            <h2 className="text-sm font-medium">Available Examinations</h2>
            <div className="space-y-2">
              {exams.map((ex) => (
                <div
                  key={ex.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#27272A] p-3 text-sm"
                >
                  <div>
                    <div className="font-medium">{ex.name}</div>
                    <div className="font-mono text-xs text-[#A1A1AA]">
                      {ex.id} | {ex.questionCount} Qs | {ex.durationMinutes} mins
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleEnroll(ex.id)}
                      className="rounded bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#09090B]"
                    >
                      {ex.enrollment ? "Enrolled" : "Enroll (Digital)"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedExamId(ex.id)}
                      className="rounded border border-[#27272A] px-3 py-1.5 text-xs"
                    >
                      Select
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleCheckWaitingRoom}
                className="rounded border border-[#27272A] px-4 py-2 text-xs font-medium"
              >
                Check Waiting Room
              </button>
              <button
                type="button"
                onClick={handleStartExam}
                className="rounded bg-[#FAFAFA] px-4 py-2 text-xs font-semibold text-[#09090B]"
              >
                Start Examination
              </button>
            </div>
            {waitingRoom && (
              <pre className="overflow-auto rounded bg-black/50 p-3 font-mono text-xs text-[#A1A1AA]">
                {JSON.stringify(waitingRoom, null, 2)}
              </pre>
            )}
          </section>
        )}

        {activeQ && !receipt && (
          <section className="grid gap-6 md:grid-cols-[1fr_240px]">
            <div className="space-y-4 rounded-lg border border-[#27272A] bg-[#111113] p-5">
              <QuestionRenderer
                question={{
                  id: activeQ.questionId,
                  sourceId: null,
                  topicCode: activeQ.topicCode,
                  topicName: activeQ.topicName,
                  subject: activeQ.subject,
                  originalChapter: "",
                  originalExam: "",
                  difficulty: 0,
                  blocks: activeQ.blocks,
                  options: activeQ.options,
                }}
                questionNumber={activeQ.questionNumber}
                selectedOptionId={activeQ.savedAnswer ?? undefined}
                onSelectOption={(optId) => handleSaveAnswer(activeQ, optId)}
              />
              <div className="flex flex-wrap justify-between gap-2 border-t border-[#27272A] pt-4">
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="rounded border border-[#27272A] px-3 py-1.5 text-xs disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={currentIdx >= questions.length - 1}
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className="rounded border border-[#27272A] px-3 py-1.5 text-xs disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleSaveAnswer(activeQ, "")}
                    className="rounded border border-[#27272A] px-3 py-1.5 text-xs"
                  >
                    Clear Answer
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleSaveAnswer(activeQ, activeQ.savedAnswer ?? "", !activeQ.markedForReview)
                    }
                    className="rounded border border-[#27272A] px-3 py-1.5 text-xs"
                  >
                    {activeQ.markedForReview ? "Unmark Review" : "Mark for Review"}
                  </button>
                  <button
                    type="button"
                    onClick={handleSubmit}
                    className="rounded bg-[#FAFAFA] px-4 py-1.5 text-xs font-semibold text-[#09090B]"
                  >
                    Submit Exam
                  </button>
                </div>
              </div>
            </div>

            <aside className="rounded-lg border border-[#27272A] bg-[#111113] p-4">
              <div className="mb-3 text-xs font-medium text-[#A1A1AA]">
                Navigator ({questions.length})
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {questions.map((q, idx) => (
                  <button
                    key={q.questionId}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`rounded border py-1 font-mono text-xs ${
                      idx === currentIdx
                        ? "border-[#FAFAFA] bg-[#FAFAFA] text-[#09090B]"
                        : q.markedForReview
                        ? "border-amber-600 bg-amber-950/40 text-amber-300"
                        : q.savedAnswer
                        ? "border-emerald-700 bg-emerald-950/40 text-emerald-300"
                        : "border-[#27272A] text-[#A1A1AA]"
                    }`}
                  >
                    {q.questionNumber}
                  </button>
                ))}
              </div>
            </aside>
          </section>
        )}

        {receipt && (
          <section className="rounded-lg border border-emerald-800 bg-[#111113] p-5">
            <h2 className="text-sm font-semibold text-emerald-400">
              Submission Receipt
            </h2>
            <pre className="mt-2 font-mono text-xs text-[#A1A1AA]">
              {JSON.stringify(receipt, null, 2)}
            </pre>
          </section>
        )}

        {results.length > 0 && (
          <section className="rounded-lg border border-[#27272A] bg-[#111113] p-5">
            <h2 className="mb-2 text-sm font-medium">Published Results</h2>
            <pre className="overflow-auto font-mono text-xs text-[#A1A1AA]">
              {JSON.stringify(results, null, 2)}
            </pre>
          </section>
        )}
      </div>
    </main>
  );
}
