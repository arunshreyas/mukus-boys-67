"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ActionButton,
  EmptyState,
  FeedbackBanner,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/ui/Primitives";

interface ExamDetails {
  id: string;
  name: string;
  description: string | null;
  deliveryMode: string;
  releaseTime: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  status: string;
  questionCount: number;
  maximumMarks: number;
  registrationOpen: boolean;
  instructions: string[];
  enrollment: {
    id: string;
    deliveryMode: string;
    enrollmentStatus: string;
    admissionRef: string | null;
    centre: { code: string; name: string; registeredLocation: string | null } | null;
  } | null;
  publishedResult: {
    id: string;
    score: number;
    maxScore: number;
    percentage: number | null;
  } | null;
}

interface WaitingRoomInfo {
  canStart: boolean;
  releaseAuthorized: boolean;
  trustedTimeAuthorized: boolean;
  withinExamWindow: boolean;
  paperAssigned: boolean;
  blockingReason: string | null;
  existingAttemptStatus: string | null;
}

export default function StudentExamDetailPage() {
  const { id: examId } = useParams<{ id: string }>();
  const [details, setDetails] = useState<ExamDetails | null>(null);
  const [admission, setAdmission] = useState<Record<string, unknown> | null>(null);
  const [waitingRoom, setWaitingRoom] = useState<WaitingRoomInfo | null>(null);
  const [ackInstructions, setAckInstructions] = useState(false);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/exams/${examId}/student-details`);
      if (!res.ok) {
        setDetails(null);
        return;
      }
      const d = await res.json();
      const ex: ExamDetails = d.exam;
      setDetails(ex);

      if (ex.enrollment) {
        const admRes = await fetch(`/api/v1/students/me/exams/${examId}/admission`);
        if (admRes.ok) {
          const ad = await admRes.json();
          setAdmission(ad.admission ?? null);
        }
        if (ex.enrollment.deliveryMode === "DIGITAL") {
          const wrRes = await fetch(`/api/v1/students/me/exams/${examId}/waiting-room`);
          if (wrRes.ok) {
            const wr = await wrRes.json();
            setWaitingRoom(wr.waitingRoom ?? null);
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, [examId]);

  useEffect(() => {
    const t = setTimeout(() => void loadDetail(), 0);
    return () => clearTimeout(t);
  }, [loadDetail]);

  async function handleEnroll(mode: "DIGITAL" | "PHYSICAL") {
    setEnrolling(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/exams/${examId}/enroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryMode: mode }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({ tone: "error", message: d?.error?.message ?? "Enrolment failed" });
      } else {
        setFeedback({ tone: "success", message: `Enrolled successfully (${mode}).` });
        await loadDetail();
      }
    } finally {
      setEnrolling(false);
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge={details ? details.status : "Examination details"}
        title={details ? details.name : "Examination overview"}
        description={
          details?.description ??
          "Review timing, marking rules, centre assignment, and pre-examination integrity policy before entering the exam room."
        }
        actions={
          <Link
            href="/student/exams"
            className="rounded-md border border-[#27272A] bg-[#18181B] px-3.5 py-2 text-[13px] font-medium text-[#FAFAFA]"
          >
            Back to examinations
          </Link>
        }
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : !details ? (
        <EmptyState
          title="Examination unavailable"
          description="This examination is unavailable or in draft preparation."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetricTile label="Questions" value={details.questionCount} hint="Single-correct MCQs" />
            <MetricTile label="Total Marks" value={details.maximumMarks} hint="+1 each · 0 negative" />
            <MetricTile label="Duration" value={`${details.durationMinutes}m`} hint="Server enforced" />
            <MetricTile
              label="Delivery Mode"
              value={details.enrollment?.deliveryMode ?? details.deliveryMode}
              hint={details.enrollment ? details.enrollment.enrollmentStatus : "Not enrolled"}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel title="Schedule & eligibility">
              <dl className="grid grid-cols-2 gap-3 font-mono text-[12px]">
                <div>
                  <dt className="text-[#71717A]">RELEASE TIME (UTC)</dt>
                  <dd className="text-[#FAFAFA]">{details.releaseTime.slice(0, 19).replace("T", " ")}</dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">START WINDOW (UTC)</dt>
                  <dd className="text-[#FAFAFA]">{details.startTime.slice(0, 19).replace("T", " ")}</dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">END WINDOW (UTC)</dt>
                  <dd className="text-[#FAFAFA]">{details.endTime.slice(0, 19).replace("T", " ")}</dd>
                </div>
                <div>
                  <dt className="text-[#71717A]">ASSIGNED CENTRE</dt>
                  <dd className="text-[#FAFAFA]">
                    {details.enrollment?.centre
                      ? `${details.enrollment.centre.code} · ${details.enrollment.centre.name}`
                      : "Assigned on registration"}
                  </dd>
                </div>
              </dl>

              {!details.enrollment && (
                <div className="mt-5 pt-4 border-t border-[#27272A] flex flex-wrap items-center gap-3">
                  {details.deliveryMode === "DIGITAL" && (
                    <ActionButton
                      variant="primary"
                      disabled={!details.registrationOpen || enrolling}
                      onClick={() => handleEnroll("DIGITAL")}
                    >
                      Enroll Digital
                    </ActionButton>
                  )}
                  {details.deliveryMode === "PHYSICAL" && (
                    <ActionButton
                      variant="secondary"
                      disabled={!details.registrationOpen || enrolling}
                      onClick={() => handleEnroll("PHYSICAL")}
                    >
                      Enroll Physical
                    </ActionButton>
                  )}
                  <span className="text-[12px] text-[#71717A]">
                    Your enrolment binds you to this unified national examination regardless of your allocated centre&apos;s network connectivity.
                  </span>
                </div>
              )}
            </Panel>

            <Panel
              title="Admit card"
              rightSlot={
                admission ? (
                  <ActionButton variant="secondary" onClick={() => window.print()}>
                    Print admit card
                  </ActionButton>
                ) : undefined
              }
            >
              {!admission ? (
                <EmptyState
                  title="No admit card issued yet"
                  description="Enroll in this examination to generate your verified admission reference."
                />
              ) : (
                <dl className="grid grid-cols-2 gap-3 font-mono text-[12px]">
                  <div>
                    <dt className="text-[#71717A]">ADMISSION REF</dt>
                    <dd className="text-[#FAFAFA]">{String(admission.admissionRef ?? "—")}</dd>
                  </div>
                  <div>
                    <dt className="text-[#71717A]">REPORTING TIME</dt>
                    <dd className="text-[#FAFAFA]">
                      {String(admission.reportingTime ?? "—").slice(0, 19).replace("T", " ")} UTC
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#71717A]">CENTRE LOCATION</dt>
                    <dd className="text-[#FAFAFA]">
                      {details.enrollment?.centre?.registeredLocation ?? "Online / Allocated"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#71717A]">PUBLISHED RESULT</dt>
                    <dd className="text-[#FAFAFA]">
                      {details.publishedResult
                        ? `${details.publishedResult.score}/${details.publishedResult.maxScore}`
                        : "Pending"}
                    </dd>
                  </div>
                </dl>
              )}
            </Panel>
          </div>

          <Panel
            title="Pre-examination instructions & integrity disclosure"
            subtitle="Read carefully before starting a digital session."
          >
            <ul className="list-disc pl-5 space-y-1.5 text-[13px] text-[#A1A1AA]">
              {details.instructions.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
              <li>
                Countdown timers reflect a server-authoritative deadline; refreshing or switching devices cannot extend submission time.
              </li>
              <li>
                Answers autosave on selection. If network connectivity drops, retry indicators notify you clearly before submission.
              </li>
              <li>
                Browser tab visibility and fullscreen state transitions are recorded solely as contextual human-review signals — no automated penalties or webcam surveillance exist.
              </li>
            </ul>

            {details.enrollment?.deliveryMode === "DIGITAL" && (
              <div className="mt-5 pt-4 border-t border-[#27272A] space-y-4">
                {waitingRoom && (
                  <div className="flex flex-wrap gap-2">
                    <StatusPill
                      tone={waitingRoom.paperAssigned ? "success" : "warning"}
                      label={waitingRoom.paperAssigned ? "PAPER ALLOCATED" : "PAPER PENDING"}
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
                      label={waitingRoom.withinExamWindow ? "WINDOW OPEN" : "OUTSIDE WINDOW"}
                    />
                  </div>
                )}

                {waitingRoom?.blockingReason && (
                  <FeedbackBanner tone="info" message={waitingRoom.blockingReason} />
                )}

                <label className="flex items-start gap-2.5 text-[13px] text-[#FAFAFA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ackInstructions}
                    onChange={(e) => setAckInstructions(e.target.checked)}
                    className="mt-1 rounded border-[#27272A] bg-[#09090B]"
                  />
                  <span>
                    I acknowledge the examination duration, autosave behaviour, server-enforced deadline, and non-conclusive tab visibility policy.
                  </span>
                </label>

                <div className="flex flex-wrap gap-2">
                  {waitingRoom?.canStart && ackInstructions ? (
                    <Link
                      href={`/student/exam?examId=${details.id}&ack=1`}
                      className="rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-semibold text-[#09090B]"
                    >
                      {waitingRoom.existingAttemptStatus === "IN_PROGRESS"
                        ? "Resume digital examination"
                        : "Enter exam room"}
                    </Link>
                  ) : (
                    <ActionButton variant="primary" disabled>
                      {!waitingRoom?.canStart
                        ? "Waiting for authorised release window"
                        : "Acknowledge instructions above to start"}
                    </ActionButton>
                  )}
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
