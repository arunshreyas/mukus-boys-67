"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { QuestionRenderer } from "@/components/questions/QuestionRenderer";
import {
  ActionButton,
  ConfirmModal,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
} from "@/components/ui/Primitives";
import type { RenderableQuestion } from "@/services/ingestion/types";

interface EnrolledExamItem {
  id: string;
  deliveryMode: string;
  enrollmentStatus: string;
  exam: {
    id: string;
    name: string;
    durationMinutes: number;
    questionCount: number;
    status: string;
  };
  attempt?: {
    id: string;
    attemptStatus: string;
  } | null;
}

interface WaitingRoomStatus {
  examId: string;
  examName: string;
  examStatus: string;
  durationMinutes: number;
  serverTime: string;
  paperAssigned: boolean;
  releaseAuthorized: boolean;
  trustedTimeAuthorized: boolean;
  withinExamWindow: boolean;
  canStart: boolean;
  existingAttemptId: string | null;
  existingAttemptStatus: string | null;
  blockingReason: string | null;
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

function StudentExamRoomInner() {
  const searchParams = useSearchParams();
  const urlExamId = searchParams.get("examId") ?? "";
  const preAck = searchParams.get("ack") === "1";

  const [enrollments, setEnrollments] = useState<EnrolledExamItem[]>([]);
  const [selectedExamId, setSelectedExamId] = useState(urlExamId);
  const [waitingRoom, setWaitingRoom] = useState<WaitingRoomStatus | null>(null);
  const [ackChecked, setAckChecked] = useState(preAck);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<AttemptQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [deadlineIso, setDeadlineIso] = useState<string | null>(null);
  const [remainingText, setRemainingText] = useState("--:--");
  const [isOnline, setIsOnline] = useState(true);
  const [saveState, setSaveState] = useState<"IDLE" | "SAVING" | "SAVED" | "FAILED">("IDLE");
  const [failedPayload, setFailedPayload] = useState<{
    question: AttemptQuestion;
    selectedOption: string;
    markedForReview: boolean;
  } | null>(null);
  const [visibilityCount, setVisibilityCount] = useState(0);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadQuestionsForAttempt = useCallback(async (id: string) => {
    const qRes = await fetch(`/api/v1/students/me/attempts/${id}/questions`);
    const qData = await qRes.json().catch(() => null);
    if (!qRes.ok) {
      setError(qData?.error?.message ?? "Failed to retrieve attempt questions");
      return;
    }
    setAttemptId(id);
    setQuestions(qData.questions ?? []);
    setDeadlineIso(qData.deadline ?? null);
    setSaveState("SAVED");
  }, []);

  const refreshWaitingRoom = useCallback(
    async (examId: string) => {
      if (!examId) return;
      const wrRes = await fetch(`/api/v1/students/me/exams/${examId}/waiting-room`);
      const wrData = await wrRes.json().catch(() => null);
      if (!wrRes.ok) {
        setWaitingRoom(null);
        setError(wrData?.error?.message ?? "Waiting room check failed");
        return;
      }
      const wr: WaitingRoomStatus = wrData.waitingRoom;
      setWaitingRoom(wr);
      if (wr.existingAttemptId && wr.existingAttemptStatus === "IN_PROGRESS") {
        await loadQuestionsForAttempt(wr.existingAttemptId);
      }
    },
    [loadQuestionsForAttempt]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      if (typeof navigator !== "undefined") setIsOnline(navigator.onLine);
    }, 0);
    const onOnline = () => {
      setIsOnline(true);
      if (attemptId) {
        fetch(`/api/v1/students/me/attempts/${attemptId}/events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ eventType: "RECONNECTED", clientTimestamp: new Date().toISOString() }),
        }).catch(() => undefined);
      }
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      clearTimeout(t);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [attemptId]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/v1/students/me/exams?filter=upcoming");
        if (res.ok && active) {
          const d = await res.json();
          const digitalOnly: EnrolledExamItem[] = (d.enrollments ?? []).filter(
            (e: EnrolledExamItem) => e.deliveryMode === "DIGITAL"
          );
          setEnrollments(digitalOnly);
          const targetId = urlExamId || digitalOnly[0]?.exam.id || "";
          if (targetId) {
            setSelectedExamId(targetId);
            await refreshWaitingRoom(targetId);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [urlExamId, refreshWaitingRoom]);

  useEffect(() => {
    if (!deadlineIso || receipt) return;
    const tick = () => {
      const diff = Math.max(0, new Date(deadlineIso).getTime() - Date.now());
      const mins = Math.floor(diff / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setRemainingText(`${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [deadlineIso, receipt]);

  useEffect(() => {
    if (!attemptId || receipt) return;
    const onVis = () => {
      const eventType = document.hidden ? "VISIBILITY_HIDDEN" : "VISIBILITY_VISIBLE";
      if (document.hidden) {
        setVisibilityCount((c) => c + 1);
      }
      fetch(`/api/v1/students/me/attempts/${attemptId}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType, clientTimestamp: new Date().toISOString() }),
      }).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [attemptId, receipt]);

  async function handleStartExam() {
    if (!selectedExamId || !ackChecked) return;
    setError(null);
    const startRes = await fetch(`/api/v1/students/me/exams/${selectedExamId}/start`, {
      method: "POST",
    });
    const startData = await startRes.json().catch(() => null);
    if (!startRes.ok) {
      setError(startData?.error?.message ?? "Cannot start examination");
      return;
    }
    await loadQuestionsForAttempt(startData.attempt.id as string);
  }

  async function handleSaveAnswer(
    question: AttemptQuestion,
    selectedOption: string,
    markedForReview = question.markedForReview
  ) {
    if (!attemptId) return;
    setSaveState("SAVING");
    setError(null);
    try {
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
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setSaveState("FAILED");
        setFailedPayload({ question, selectedOption, markedForReview });
        setError(
          data?.error?.message ??
            "Answer could not be saved. Retry when connection stabilises."
        );
        return;
      }
      setSaveState("SAVED");
      setFailedPayload(null);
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
    } catch {
      setSaveState("FAILED");
      setFailedPayload({ question, selectedOption, markedForReview });
      setError("Network error while saving answer. Do not navigate away until retry succeeds.");
    }
  }

  async function handleConfirmSubmit() {
    if (!attemptId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/students/me/attempts/${attemptId}/submit`, {
        method: "POST",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? "Submission failed. Retry safely.");
        return;
      }
      setShowConfirmModal(false);
      setReceipt(data.receipt);
    } finally {
      setSubmitting(false);
    }
  }

  const activeQ = questions[currentIdx];
  const answeredCount = questions.filter((q) => Boolean(q.savedAnswer)).length;
  const markedCount = questions.filter((q) => q.markedForReview).length;
  const unansweredCount = questions.length - answeredCount;

  return (
    <div className="space-y-6">
      <PageHeader
        badge={
          attemptId && !receipt
            ? `Timer ${remainingText} · ${isOnline ? "ONLINE" : "OFFLINE"}`
            : "Digital exam workspace"
        }
        title={waitingRoom ? waitingRoom.examName : "Digital examination room"}
        description="Distraction-free single-correct MCQ session with server-authoritative deadline enforcement and optimistic answer revisions."
        actions={
          attemptId && !receipt ? (
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill
                tone={
                  saveState === "SAVED"
                    ? "success"
                    : saveState === "FAILED"
                    ? "danger"
                    : "warning"
                }
                label={
                  saveState === "FAILED"
                    ? "SAVE FAILED"
                    : saveState === "SAVING"
                    ? "SAVING..."
                    : "SAVED TO SERVER"
                }
              />
              {failedPayload && (
                <ActionButton
                  variant="danger"
                  onClick={() =>
                    handleSaveAnswer(
                      failedPayload.question,
                      failedPayload.selectedOption,
                      failedPayload.markedForReview
                    )
                  }
                >
                  Retry save
                </ActionButton>
              )}
              <ActionButton
                variant="secondary"
                onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}
              >
                Fullscreen
              </ActionButton>
            </div>
          ) : undefined
        }
      />

      {error && <FeedbackBanner tone="error" message={error} />}
      {!isOnline && attemptId && (
        <FeedbackBanner
          tone="error"
          message="Network connection lost. Answers cannot persist while offline — reconnect before clicking Submit."
        />
      )}
      {visibilityCount > 0 && attemptId && !receipt && (
        <FeedbackBanner
          tone="info"
          message={`Tab visibility change observed (${visibilityCount}). Contextual signal only — never an automatic disqualification.`}
        />
      )}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : !attemptId ? (
        <Panel
          title="Enter waiting room"
          subtitle="Select an active digital enrolment, verify trusted-time release readiness, and acknowledge examination rules."
        >
          {enrollments.length === 0 ? (
            <EmptyState
              title="No active digital enrolments"
              description="Enroll in a digital examination on the Examinations page before entering the waiting room."
            />
          ) : (
            <div className="space-y-5">
              <div className="max-w-md">
                <FieldLabel htmlFor="exam-room-select">Enrolled digital examination</FieldLabel>
                <SelectInput
                  id="exam-room-select"
                  value={selectedExamId}
                  onChange={(e) => {
                    setSelectedExamId(e.target.value);
                    void refreshWaitingRoom(e.target.value);
                  }}
                >
                  {enrollments.map((enr) => (
                    <option key={enr.exam.id} value={enr.exam.id}>
                      {enr.exam.name} ({enr.exam.status})
                    </option>
                  ))}
                </SelectInput>
              </div>

              {waitingRoom && (
                <div className="rounded-lg border border-[#27272A] bg-[#09090B] p-4 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <StatusPill
                      tone={waitingRoom.paperAssigned ? "success" : "warning"}
                      label={waitingRoom.paperAssigned ? "PAPER ASSIGNED" : "NO PAPER"}
                    />
                    <StatusPill
                      tone={waitingRoom.releaseAuthorized ? "success" : "warning"}
                      label={waitingRoom.releaseAuthorized ? "RELEASED" : "SEALED"}
                    />
                    <StatusPill
                      tone={waitingRoom.trustedTimeAuthorized ? "success" : "warning"}
                      label={waitingRoom.trustedTimeAuthorized ? "TTA VERIFIED" : "AWAITING TTA"}
                    />
                    <StatusPill
                      tone={waitingRoom.withinExamWindow ? "success" : "warning"}
                      label={waitingRoom.withinExamWindow ? "WINDOW ACTIVE" : "OUTSIDE WINDOW"}
                    />
                  </div>
                  {waitingRoom.blockingReason && (
                    <p className="font-mono text-[12px] text-[#FCD34D]">
                      {waitingRoom.blockingReason}
                    </p>
                  )}
                </div>
              )}

              <label className="flex items-start gap-2.5 text-[13px] text-[#FAFAFA] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ackChecked}
                  onChange={(e) => setAckChecked(e.target.checked)}
                  className="mt-1 rounded border-[#27272A] bg-[#09090B]"
                />
                <span>
                  I confirm I have read the rules: deadline is enforced server-side, answers autosave on click, and tab switches are logged as non-conclusive review signals only.
                </span>
              </label>

              <div className="flex flex-wrap gap-2">
                <ActionButton
                  variant="secondary"
                  disabled={!selectedExamId}
                  onClick={() => void refreshWaitingRoom(selectedExamId)}
                >
                  Refresh waiting room
                </ActionButton>
                <ActionButton
                  variant="primary"
                  disabled={!waitingRoom?.canStart || !ackChecked}
                  onClick={handleStartExam}
                >
                  {waitingRoom?.existingAttemptStatus === "IN_PROGRESS"
                    ? "Resume examination"
                    : "Start examination"}
                </ActionButton>
              </div>
            </div>
          )}
        </Panel>
      ) : receipt ? (
        <Panel title="Examination submitted" subtitle="Your answers are sealed for server-side evaluation.">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
            <MetricTile label="Attempt ID" value={String(receipt.attemptId ?? attemptId).slice(0, 12)} />
            <MetricTile label="Answered" value={`${answeredCount}/${questions.length}`} />
            <MetricTile label="Status" value="SUBMITTED" hint="Idempotent receipt saved" />
          </div>
          <pre className="rounded border border-[#27272A] bg-[#09090B] p-4 font-mono text-[12px] text-[#A1A1AA] overflow-x-auto mb-5">
            {JSON.stringify(receipt, null, 2)}
          </pre>
          <Link
            href="/student/results"
            className="inline-flex rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B]"
          >
            View results &amp; history
          </Link>
        </Panel>
      ) : activeQ ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_280px] items-start">
          <Panel>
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
              onSelectOption={(optId) => void handleSaveAnswer(activeQ, optId)}
            />

            <div className="mt-6 pt-4 border-t border-[#27272A] flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <ActionButton
                  variant="secondary"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                >
                  Previous
                </ActionButton>
                <ActionButton
                  variant="secondary"
                  disabled={currentIdx >= questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                >
                  Next
                </ActionButton>
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionButton
                  variant="secondary"
                  onClick={() => void handleSaveAnswer(activeQ, "")}
                >
                  Clear answer
                </ActionButton>
                <ActionButton
                  variant="secondary"
                  onClick={() =>
                    void handleSaveAnswer(activeQ, activeQ.savedAnswer ?? "", !activeQ.markedForReview)
                  }
                >
                  {activeQ.markedForReview ? "Unmark review" : "Mark for review"}
                </ActionButton>
                <ActionButton variant="primary" onClick={() => setShowConfirmModal(true)}>
                  Submit exam
                </ActionButton>
              </div>
            </div>
          </Panel>

          <Panel
            title={`Question palette (${questions.length})`}
            subtitle={`${answeredCount} answered · ${markedCount} marked · ${unansweredCount} left`}
          >
            <div className="grid grid-cols-5 gap-1.5 mb-4">
              {questions.map((q, idx) => {
                const isCurr = idx === currentIdx;
                return (
                  <button
                    key={q.questionId}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    aria-label={`Question ${q.questionNumber}`}
                    className={`rounded border py-1.5 font-mono text-[12px] cursor-pointer ${
                      isCurr
                        ? "border-[#FAFAFA] bg-[#FAFAFA] text-[#09090B] font-semibold"
                        : q.markedForReview
                        ? "border-[#F59E0B] bg-[#F59E0B]/15 text-[#FCD34D]"
                        : q.savedAnswer
                        ? "border-[#22C55E]/60 bg-[#22C55E]/15 text-[#86EFAC]"
                        : "border-[#27272A] bg-[#09090B] text-[#A1A1AA]"
                    }`}
                  >
                    {q.questionNumber}
                  </button>
                );
              })}
            </div>
            <div className="space-y-1 font-mono text-[11px] text-[#71717A] border-t border-[#27272A] pt-3">
              <div>White: Current · Green: Saved</div>
              <div>Amber: Review · Dark: Unanswered</div>
            </div>
          </Panel>
        </div>
      ) : (
        <LoadingSkeleton rows={3} />
      )}

      <ConfirmModal
        open={showConfirmModal}
        title="Confirm final submission"
        description={`Total: ${questions.length} · Answered: ${answeredCount} · Unanswered: ${unansweredCount} · Marked for review: ${markedCount} · Remaining time: ${remainingText}. Once submitted, answers cannot be edited.`}
        confirmLabel="Submit examination"
        confirmVariant="primary"
        busy={submitting}
        onCancel={() => setShowConfirmModal(false)}
        onConfirm={() => void handleConfirmSubmit()}
      />
    </div>
  );
}

export default function StudentExamRoomPage() {
  return (
    <Suspense fallback={<LoadingSkeleton rows={4} />}>
      <StudentExamRoomInner />
    </Suspense>
  );
}
