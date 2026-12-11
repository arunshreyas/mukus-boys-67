"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { QuestionRenderer } from "@/components/questions/QuestionRenderer";
import {
  ActionButton,
  ConfirmModal,
  FeedbackBanner,
  FieldLabel,
  Panel,
  StatusPill,
  TextInput,
} from "@/components/ui/Primitives";
import type { RenderableQuestion } from "@/services/ingestion/types";

interface TerminalQuestion {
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

interface VerifiedSessionInfo {
  sessionToken: string;
  workstation: {
    id: string;
    code: string;
    seatNumber: number;
    centreId: string;
    centreCode: string;
    centreName: string;
    centreLocation: string;
  };
  candidate: {
    id: string;
    rollNumber: string;
    fullName: string;
    seatNumber: number | null;
    attendanceStatus: string;
    existingAttemptStatus: string | null;
  };
  exam: {
    id: string;
    name: string;
    status: string;
    releaseTimeIso: string;
    startTimeIso: string;
    endTimeIso: string;
    durationMinutes: number;
    questionCount: number;
    instructions?: string;
  };
}

interface DeviceReadiness {
  workstationCode: string;
  seatNumber: number;
  centreCode: string;
  centreName: string;
  exam: VerifiedSessionInfo["exam"];
  unlocked: boolean;
}

interface WaitingRoomState {
  examId: string;
  examName: string;
  workstationCode: string;
  seatNumber: number;
  durationMinutes: number;
  releaseTimeIso: string;
  startTimeIso: string;
  endTimeIso: string;
  serverTimeIso: string;
  paperAssigned: boolean;
  releaseAuthorized: boolean;
  trustedTimeAuthorized: boolean;
  withinExamWindow: boolean;
  canStart: boolean;
  blockingReason: string | null;
  existingAttemptId: string | null;
  existingAttemptStatus: string | null;
  instructions?: string[];
}

function WorkstationTerminalInner({ basePath }: { basePath: string }) {
  const sessionStorageKey = `gp_terminal_session_v1${basePath}`;
  const [workstationCode, setWorkstationCode] = useState(
    () => new URLSearchParams(window.location.search).get("ws") ?? ""
  );
  const [deviceSecret, setDeviceSecret] = useState("");
  const [device, setDevice] = useState<DeviceReadiness | null>(null);
  const [rollNumber, setRollNumber] = useState("");
  const [fullName, setFullName] = useState("");

  const [session, setSession] = useState<VerifiedSessionInfo | null>(() => {
    try {
      const saved = sessionStorage.getItem(sessionStorageKey);
      return saved ? JSON.parse(saved).session : null;
    } catch {
      return null;
    }
  });
  const [waitingRoom, setWaitingRoom] = useState<WaitingRoomState | null>(null);
  const [ackInstructions, setAckInstructions] = useState(false);

  const [attemptStarted, setAttemptStarted] = useState(false);
  const [questions, setQuestions] = useState<TerminalQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [deadlineSample, setDeadlineSample] = useState<{ remainingMs: number; at: number } | null>(null);
  const [remainingText, setRemainingText] = useState("--:--");

  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine);
  const [localRuntimeHealthy, setLocalRuntimeHealthy] = useState(true);
  const savingAnswer = useRef(false);
  const [saveState, setSaveState] = useState<"IDLE" | "SAVING" | "SAVED" | "FAILED">("IDLE");
  const [failedWrite, setFailedWrite] = useState<{
    question: TerminalQuestion;
    selectedOption: string;
    markedForReview: boolean;
  } | null>(null);
  const [visibilitySignals, setVisibilitySignals] = useState(0);

  const [showConfirmSubmit, setShowConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function checkLocalDevice() {
      try {
        const response = await fetch(`${basePath}/local/workstation/device`);
        if (response.ok) {
          const readiness = await response.json();
          if (active) setDevice(readiness);
        } else if (response.status === 401 && active) {
          setDevice(null);
        }
        if (active) setLocalRuntimeHealthy(response.status < 500);
      } catch {
        if (active) setLocalRuntimeHealthy(false);
      }
    }
    void checkLocalDevice();
    const interval = setInterval(() => void checkLocalDevice(), 10_000);
    return () => { active = false; clearInterval(interval); };
  }, [basePath]);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const refreshWaitingRoom = useCallback(
    async (sess: VerifiedSessionInfo) => {
      try {
        const res = await fetch(
          `${basePath}/local/workstation/waiting-room`,
          { headers: { Authorization: `Bearer ${sess.sessionToken}` } }
        );
        const d = await res.json().catch(() => null);
        if (!res.ok) {
          setLocalRuntimeHealthy(res.status < 500);
          setError(d?.error?.message ?? "Unable to check terminal waiting room");
          if (res.status === 401) {
            sessionStorage.removeItem(sessionStorageKey);
            setSession(null);
          }
          return;
        }
        setLocalRuntimeHealthy(true);
        setWaitingRoom(d.waitingRoom);
      } catch {
        setLocalRuntimeHealthy(false);
      }
    },
    [basePath, sessionStorageKey]
  );

  const loadQuestions = useCallback(
    async (sess: VerifiedSessionInfo) => {
      const res = await fetch(
        `${basePath}/local/workstation/questions`,
        { headers: { Authorization: `Bearer ${sess.sessionToken}` } }
      );
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setError(d?.error?.message ?? "Failed to load examination questions");
        return false;
      }
      setQuestions(d.questions ?? []);
      setDeadlineSample({ remainingMs: Date.parse(d.deadline) - Date.parse(d.serverTime), at: performance.now() });
      setAttemptStarted(true);
      setSaveState("IDLE");
      return true;
    },
    [basePath]
  );

  useEffect(() => {
    if (!session || attemptStarted || receipt) return;
    const initial = setTimeout(() => void refreshWaitingRoom(session), 0);
    const timer = setInterval(() => void refreshWaitingRoom(session), 10_000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [session, attemptStarted, receipt, refreshWaitingRoom]);

  // Resume active in-progress attempt cleanly on refresh
  useEffect(() => {
    if (!session || !waitingRoom || attemptStarted || receipt) return;
    const timer = setTimeout(() => {
      const status = waitingRoom.existingAttemptStatus;
      if (status === "IN_PROGRESS" && waitingRoom.releaseAuthorized) {
        void loadQuestions(session).catch(() => setLocalRuntimeHealthy(false));
      } else if (status && ["SUBMITTED", "AUTO_SUBMITTED", "EVALUATED"].includes(status)) {
        setReceipt({ attemptId: waitingRoom.existingAttemptId, status });
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [session, waitingRoom, attemptStarted, receipt, loadQuestions]);

  // Authoritative countdown timer
  useEffect(() => {
    if (!deadlineSample || !attemptStarted || receipt) return;
    const tick = () => {
      const diffMs = Math.max(0, deadlineSample.remainingMs - (performance.now() - deadlineSample.at));
      const mins = Math.floor(diffMs / 60_000);
      const secs = Math.floor((diffMs % 60_000) / 1000);
      setRemainingText(`${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`);
    };
    const initial = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => { clearTimeout(initial); clearInterval(id); };
  }, [deadlineSample, attemptStarted, receipt]);

  // Proportionate non-conclusive telemetry
  useEffect(() => {
    if (!session || !attemptStarted || receipt) return;
    const onVis = () => {
      if (document.hidden) {
        setVisibilitySignals((c) => c + 1);
        void fetch(`${basePath}/local/workstation/event`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.sessionToken}`,
          },
          body: JSON.stringify({
            eventType: "VISIBILITY_HIDDEN",
            clientTimestamp: new Date().toISOString(),
            clientTimestampIso: new Date().toISOString(),
          }),
        }).catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [basePath, session, attemptStarted, receipt]);

  async function handleIdentify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (!device) {
        const setupResponse = await fetch(`${basePath}/local/workstation/device`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workstationCode: workstationCode.trim(), deviceSecret }),
        });
        const readiness = await setupResponse.json();
        if (!setupResponse.ok) {
          setError(readiness.error?.message ?? "Device authentication failed");
          return;
        }
        setDevice(readiness);
        setDeviceSecret("");
        return;
      }
      const res = await fetch(
        `${basePath}/local/workstation/identify`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rollNumber: rollNumber.trim(),
            fullName: fullName.trim(),
          }),
        }
      );
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setError(d?.error?.message ?? "Workstation or candidate authentication failed");
        return;
      }
      const verified: VerifiedSessionInfo = {
        sessionToken: d.sessionToken,
        workstation: d.workstation,
        candidate: d.candidate,
        exam: d.exam,
      };
      setDeviceSecret("");
      setSession(verified);
      sessionStorage.setItem(
        sessionStorageKey,
        JSON.stringify({ session: verified })
      );
    } catch {
      setError("Unable to reach centre examination runtime.");
    } finally {
      setBusy(false);
    }
  }

  async function handleStartExam() {
    if (!session) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(
        `${basePath}/local/workstation/start`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.sessionToken}`,
          },
          body: JSON.stringify({ shuffleQuestionOrder: true }),
        }
      );
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setError(d?.error?.message ?? "Cannot start examination");
        return;
      }
      await loadQuestions(session);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOption(
    q: TerminalQuestion,
    selectedOption: string,
    markedForReview: boolean
  ) {
    if (!session || savingAnswer.current) return;
    savingAnswer.current = true;
    setSaveState("SAVING");
    setError(null);
    try {
      const res = await fetch(
        `${basePath}/local/workstation/answer`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.sessionToken}`,
          },
          body: JSON.stringify({
            questionId: q.questionId,
            selectedOption,
            markedForReview,
            expectedRevision: q.revision,
          }),
        }
      );
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setSaveState("FAILED");
        setFailedWrite({ question: q, selectedOption, markedForReview });
        setError(d?.error?.message ?? "Answer write failed — retry required");
        return;
      }
      setLocalRuntimeHealthy(true);
      setSaveState("SAVED");
      setFailedWrite(null);
      setQuestions((prev) =>
        prev.map((item) =>
          item.questionId === q.questionId
            ? {
                ...item,
                savedAnswer: d.saved.selectedOption,
                markedForReview: d.saved.markedForReview,
                revision: d.saved.revision,
              }
            : item
        )
      );
    } catch {
      setLocalRuntimeHealthy(false);
      setSaveState("FAILED");
      setFailedWrite({ question: q, selectedOption, markedForReview });
      setError("The save was interrupted before confirmation. Retry to confirm the answer.");
    } finally {
      savingAnswer.current = false;
    }
  }

  async function handleSubmit() {
    if (!session || savingAnswer.current || failedWrite) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `${basePath}/local/workstation/submit`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.sessionToken}`,
          },
          body: JSON.stringify({ reason: "CANDIDATE_SUBMITTED" }),
        }
      );
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setError(d?.error?.message ?? "Submission failed");
        return;
      }
      setReceipt(d.receipt);
      setAttemptStarted(false);
      setShowConfirmSubmit(false);
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetTerminal() {
    sessionStorage.removeItem(sessionStorageKey);
    setSession(null);
    setWaitingRoom(null);
    setQuestions([]);
    setAttemptStarted(false);
    setReceipt(null);
    setError(null);
  }

  const currentQ = questions[currentIdx];
  const answeredCount = questions.filter((q) => q.savedAnswer && q.savedAnswer !== "").length;

  return (
    <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex flex-col">
      {/* Clean terminal top bar — zero public dashboard links */}
      <header className="border-b border-[#27272A] bg-[#0C0C0E] px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="font-mono text-[13px] font-semibold tracking-tight text-[#FAFAFA]">
            secured.terminal
          </span>
          <span className="px-2 py-0.5 rounded bg-[#18181B] border border-[#27272A] font-mono text-[11px] text-[#A1A1AA]">
            {session ? `${session.workstation.code} · SEAT ${session.workstation.seatNumber}` : workstationCode}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <StatusPill
            tone={localRuntimeHealthy ? "success" : "danger"}
            label={localRuntimeHealthy ? "CENTRE LAN ONLINE" : "CENTRE LAN LOST"}
          />
          <StatusPill
            tone={browserOnline ? "neutral" : "warning"}
            label={browserOnline ? "NETWORK INTERFACE UP" : "NETWORK INTERFACE DOWN"}
          />
          {attemptStarted && (
            <>
              <StatusPill
                tone={saveState === "SAVED" ? "success" : saveState === "FAILED" ? "danger" : "warning"}
                label={saveState === "SAVING" ? "SAVING..." : saveState === "SAVED" ? "SAVED" : saveState === "FAILED" ? "WRITE FAILED" : "READY"}
              />
              <span className="px-2.5 py-1 rounded bg-[#18181B] border border-[#27272A] text-[#FAFAFA] font-semibold">
                {remainingText}
              </span>
            </>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 md:px-6 py-8 space-y-6">
        {error && <FeedbackBanner tone="error" message={error} />}

        {/* Stage 4: Submission confirmation */}
        {receipt && session ? (
          <Panel
            title="Examination submission confirmed"
            subtitle="Your responses are recorded for central server-side evaluation."
            rightSlot={<StatusPill tone="success" label={String(receipt.status ?? "SUBMITTED")} />}
          >
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 font-mono text-[12px]">
              <div>
                <dt className="text-[#71717A]">CANDIDATE</dt>
                <dd className="text-[#FAFAFA] mt-0.5">{session.candidate.fullName} ({session.candidate.rollNumber})</dd>
              </div>
              <div>
                <dt className="text-[#71717A]">CENTRE &amp; SEAT</dt>
                <dd className="text-[#FAFAFA] mt-0.5">{session.workstation.centreCode} · Seat #{session.workstation.seatNumber} ({session.workstation.code})</dd>
              </div>
              <div>
                <dt className="text-[#71717A]">RECEIPT ID</dt>
                <dd className="text-[#FAFAFA] mt-0.5">{String(receipt.attemptId ?? "—")}</dd>
              </div>
              <div>
                <dt className="text-[#71717A]">ANSWERED QUESTIONS</dt>
                <dd className="text-[#FAFAFA] mt-0.5">{String(receipt.answeredCount ?? answeredCount)} / {session.exam.questionCount}</dd>
              </div>
              <div>
                <dt className="text-[#71717A]">EXECUTION MODE</dt>
                <dd className="text-[#FAFAFA] mt-0.5">Centre LAN · queued for central sync</dd>
              </div>
              <div>
                <dt className="text-[#71717A]">SUBMITTED AT</dt>
                <dd className="text-[#FAFAFA] mt-0.5">{String(receipt.submittedAt ?? "Recorded")}</dd>
              </div>
            </dl>
            <div className="mt-6 pt-4 border-t border-[#27272A] flex items-center justify-between">
              <span className="text-[12px] text-[#71717A]">
                Answer keys are withheld centrally and never sent to workstations.
              </span>
              <ActionButton variant="secondary" onClick={handleResetTerminal}>
                Close candidate session
              </ActionButton>
            </div>
          </Panel>
        ) : !session ? (
          /* Stage 1: Workstation Auth + Candidate Identification */
          <div className="max-w-xl mx-auto">
            <Panel
              title={device ? "Candidate identification" : "Workstation setup"}
              subtitle={device ? `${device.centreName} · Seat ${device.seatNumber}` : "A centre operator authenticates this registered workstation before candidate check-in."}
            >
              <form onSubmit={handleIdentify} className="space-y-4">
                {!device ? <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="ws-code">Workstation ID</FieldLabel>
                    <TextInput
                      id="ws-code"
                      value={workstationCode}
                      onChange={(e) => setWorkstationCode(e.target.value)}
                      placeholder="CTR-001-PC-001"
                      required
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="ws-secret">Device credential</FieldLabel>
                    <TextInput
                      id="ws-secret"
                      type="password"
                      value={deviceSecret}
                      onChange={(e) => setDeviceSecret(e.target.value)}
                      placeholder="Provisioned per-PC secret"
                      required
                    />
                  </div>
                </div>


                : <>
                <div className="space-y-1 text-sm text-zinc-300">
                  <p>Centre code {device.centreCode}</p>
                  <p>{device.exam.name}</p>
                  <p>{new Date(device.exam.startTimeIso).toLocaleString()} · {device.exam.durationMinutes} minutes</p>
                  <p>{device.unlocked ? "Paper released on LAN" : "Paper awaiting release"}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="cand-roll">Examination roll number</FieldLabel>
                    <TextInput
                      id="cand-roll"
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                      placeholder="GP-2026-0001"
                      required
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="cand-name">Candidate full name</FieldLabel>
                    <TextInput
                      id="cand-name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="As on authorised centre roster"
                      required
                    />
                  </div>
                </div>


                </>}
                <ActionButton type="submit" variant="primary" disabled={busy} className="w-full">
                  {busy ? "Verifying…" : device ? "Verify candidate identity" : "Authenticate workstation"}
                </ActionButton>
              </form>
            </Panel>
          </div>
        ) : !attemptStarted ? (
          /* Stage 2: Instructions & Waiting Room */
          <div className="space-y-6">
            <Panel
              title={session.exam.name}
              subtitle={`${session.workstation.centreCode} · ${session.workstation.centreName} · Workstation ${session.workstation.code} (Seat ${session.workstation.seatNumber})`}
              rightSlot={<StatusPill tone={waitingRoom?.canStart ? "success" : "warning"} label={waitingRoom?.canStart ? "READY TO BEGIN" : waitingRoom?.blockingReason ?? "WAITING ROOM"} />}
            >
              <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4 font-mono text-[12px] mb-5">
                <div>
                  <dt className="text-[#71717A]">CANDIDATE</dt>
                  <dd className="text-[#FAFAFA] mt-0.5">{session.candidate.fullName}</dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">ROLL NUMBER</dt>
                  <dd className="text-[#FAFAFA] mt-0.5">{session.candidate.rollNumber}</dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">PAPER RELEASE (T)</dt>
                  <dd className="text-[#FAFAFA] mt-0.5">{session.exam.releaseTimeIso.slice(11, 19)} UTC</dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">EXAM START WINDOW</dt>
                  <dd className="text-[#FAFAFA] mt-0.5">{session.exam.startTimeIso.slice(11, 19)} UTC ({session.exam.durationMinutes}m)</dd>
                </div>
              </dl>

              <div className="rounded border border-[#27272A] bg-[#09090B] p-4 space-y-2 text-[13px] text-[#A1A1AA]">
                <div className="font-mono text-[11px] uppercase text-[#FAFAFA]">
                  Centre examination instructions
                </div>
                <p className="whitespace-pre-wrap">
                  {session.exam.instructions ?? "Choose one answer per question. You can review and change your responses until you submit or time expires."}
                </p>
                {waitingRoom && Date.parse(waitingRoom.serverTimeIso) < Date.parse(waitingRoom.startTimeIso) && (
                  <p>Starts in {Math.ceil((Date.parse(waitingRoom.startTimeIso) - Date.parse(waitingRoom.serverTimeIso)) / 1000)} seconds</p>
                )}
                <label className="flex items-center gap-2 pt-2 text-[#FAFAFA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ackInstructions}
                    onChange={(e) => setAckInstructions(e.target.checked)}
                    className="rounded border-[#27272A]"
                  />
                  <span>I confirm my candidate details and examination instructions above.</span>
                </label>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <ActionButton variant="secondary" onClick={handleResetTerminal}>
                  Switch workstation / candidate
                </ActionButton>
                <ActionButton
                  variant="primary"
                  disabled={!ackInstructions || !waitingRoom?.canStart || busy}
                  onClick={handleStartExam}
                >
                  {waitingRoom?.canStart ? "Begin digital examination" : `Blocked (${waitingRoom?.blockingReason ?? "waiting"})`}
                </ActionButton>
              </div>
            </Panel>
          </div>
        ) : currentQ ? (
          /* Stage 3: Digital Examination Interface */
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
            <div className="lg:col-span-3 space-y-4">
              {failedWrite && (
                <div className="rounded border border-[#EF4444]/40 bg-[#1F1215] p-3 flex items-center justify-between gap-3 text-[12px]">
                  <span className="text-[#FCA5A5]">
                    Last selection for Q{failedWrite.question.questionNumber} is NOT yet saved.
                  </span>
                  <ActionButton
                    variant="secondary"
                    disabled={saveState === "SAVING"}
                    onClick={() =>
                      handleSaveOption(
                        failedWrite.question,
                        failedWrite.selectedOption,
                        failedWrite.markedForReview
                      )
                    }
                  >
                    Retry save
                  </ActionButton>
                </div>
              )}

              <Panel
                title={`Question ${currentQ.questionNumber} of ${questions.length}`}
                subtitle={`${session.candidate.fullName} (${session.candidate.rollNumber}) · ${currentQ.topicCode} · ${currentQ.subject}`}
                rightSlot={
                  <ActionButton
                    variant="secondary"
                    onClick={() =>
                      handleSaveOption(
                        currentQ,
                        currentQ.savedAnswer ?? "",
                        !currentQ.markedForReview
                      )
                    }
                  >
                    {currentQ.markedForReview ? "Unmark review" : "Mark for review"}
                  </ActionButton>
                }
              >
                <QuestionRenderer
                  question={{
                    id: currentQ.questionId,
                    sourceId: null,
                    subject: currentQ.subject,
                    originalChapter: currentQ.topicName,
                    originalExam: session.exam.name,
                    topicCode: currentQ.topicCode,
                    topicName: currentQ.topicName,
                    difficulty: 0,
                    blocks: currentQ.blocks,
                    options: currentQ.options,
                  }}
                  selectedOptionId={currentQ.savedAnswer ?? undefined}
                  onSelectOption={saveState === "SAVING" ? undefined : (optId) =>
                    void handleSaveOption(currentQ, optId, currentQ.markedForReview)
                  }
                />

                <div className="mt-6 pt-4 border-t border-[#27272A] flex items-center justify-between">
                  <ActionButton
                    variant="secondary"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  >
                    Previous
                  </ActionButton>
                  <div className="flex gap-2">
                    <ActionButton
                      variant="secondary"
                      disabled={currentIdx >= questions.length - 1}
                      onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    >
                      Next
                    </ActionButton>
                    <ActionButton variant="primary" disabled={saveState === "SAVING" || Boolean(failedWrite)} onClick={() => setShowConfirmSubmit(true)}>
                      Submit examination
                    </ActionButton>
                  </div>
                </div>
              </Panel>
            </div>

            <div className="space-y-4">
              <Panel
                title="Question palette"
                subtitle={`${answeredCount}/${questions.length} answered`}
              >
                <div className="grid grid-cols-6 gap-1.5 font-mono text-[11px]">
                  {questions.map((q, idx) => {
                    const isCurrent = idx === currentIdx;
                    const answered = Boolean(q.savedAnswer && q.savedAnswer !== "");
                    return (
                      <button
                        key={q.questionId}
                        type="button"
                        onClick={() => setCurrentIdx(idx)}
                        className={`h-8 rounded border text-center cursor-pointer ${
                          isCurrent
                            ? "border-[#FAFAFA] bg-[#FAFAFA] text-[#09090B] font-semibold"
                            : q.markedForReview
                            ? "border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#FCD34D]"
                            : answered
                            ? "border-[#22C55E]/50 bg-[#22C55E]/15 text-[#86EFAC]"
                            : "border-[#27272A] bg-[#09090B] text-[#A1A1AA]"
                        }`}
                      >
                        {q.questionNumber}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 pt-3 border-t border-[#27272A] font-mono text-[10px] text-[#71717A] space-y-1">
                  <div>Focus signals logged: {visibilitySignals} (non-conclusive)</div>
                  <div>Runtime: Centre LAN</div>
                </div>
              </Panel>
            </div>
          </div>
        ) : null}

        <ConfirmModal
          open={showConfirmSubmit}
          title="Submit examination?"
          description={`You have answered ${answeredCount} out of ${questions.length} questions. Final submission cannot be reopened.`}
          confirmLabel="Submit final answers"
          busy={submitting}
          onCancel={() => setShowConfirmSubmit(false)}
          onConfirm={handleSubmit}
        />
      </main>
    </div>
  );
}

export default function WorkstationTerminalPage({ basePath = "" }: { basePath?: string }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090B] text-[#A1A1AA] flex items-center justify-center font-mono text-[12px]">
          Initialising examination terminal...
        </div>
      }
    >
      <WorkstationTerminalInner basePath={basePath} />
    </Suspense>
  );
}
