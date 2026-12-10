import { prisma } from "@/lib/db/prisma";
import { verifyTrustedTimeAuthorizationRecord } from "@/services/time-authority/tta-service";

export class WaitingRoomError extends Error {
  readonly status: 403 | 404 | 409 | 422;
  readonly code: string;

  constructor(
    status: 403 | 404 | 409 | 422,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface WaitingRoomStatus {
  examId: string;
  examName: string;
  examStatus: string;
  scheduledStartTime: string;
  scheduledEndTime: string;
  releaseTime: string;
  durationMinutes: number;
  serverTime: string;
  admissionStatus: string;
  deliveryMode: string;
  paperAssigned: boolean;
  releaseAuthorized: boolean;
  trustedTimeAuthorized: boolean;
  withinExamWindow: boolean;
  canStart: boolean;
  existingAttemptId: string | null;
  existingAttemptStatus: string | null;
  blockingReason: string | null;
}

/**
 * Fail-closed waiting-room readiness check.
 * Never returns question content.
 * Requires valid student, active digital enrollment, assigned paper,
 * Phase 3 RELEASED/IN_PROGRESS state, verified TrustedTimeAuthorization,
 * and current server time within [startTime, endTime].
 */
export async function getDigitalWaitingRoomStatus(params: {
  studentUserId: string;
  examId: string;
  nowOverrideForTest?: Date;
}): Promise<WaitingRoomStatus> {
  if (params.nowOverrideForTest && process.env.NODE_ENV === "production") {
    throw new WaitingRoomError(
      403,
      "CLOCK_OVERRIDE_FORBIDDEN",
      "Time override is forbidden in production"
    );
  }
  const now = params.nowOverrideForTest ?? new Date();

  const [student, exam, enrollment, tta, attempt] = await Promise.all([
    prisma.user.findUnique({
      where: { id: params.studentUserId },
      select: { id: true, role: true, status: true },
    }),
    prisma.exam.findUnique({
      where: { id: params.examId },
      select: {
        id: true,
        name: true,
        status: true,
        releaseTime: true,
        startTime: true,
        endTime: true,
        durationMinutes: true,
        assignmentCommitment: { select: { id: true } },
      },
    }),
    prisma.examEnrollment.findUnique({
      where: {
        studentId_examId: {
          studentId: params.studentUserId,
          examId: params.examId,
        },
      },
      select: {
        id: true,
        deliveryMode: true,
        enrollmentStatus: true,
        paperId: true,
      },
    }),
    prisma.trustedTimeAuthorization.findUnique({
      where: { examId: params.examId },
    }),
    prisma.examAttempt.findUnique({
      where: {
        studentId_examId: {
          studentId: params.studentUserId,
          examId: params.examId,
        },
      },
      select: { id: true, attemptStatus: true },
    }),
  ]);

  if (!student || student.role !== "STUDENT" || student.status !== "ACTIVE") {
    throw new WaitingRoomError(
      403,
      "STUDENT_INACTIVE",
      "Active student account required"
    );
  }
  if (!exam) {
    throw new WaitingRoomError(404, "EXAM_NOT_FOUND", "Examination not found");
  }
  if (!enrollment || enrollment.enrollmentStatus === "CANCELLED") {
    throw new WaitingRoomError(
      403,
      "ENROLLMENT_REQUIRED",
      "Active examination enrollment required"
    );
  }
  if (enrollment.deliveryMode !== "DIGITAL") {
    throw new WaitingRoomError(
      409,
      "PHYSICAL_MODE_ENROLLMENT",
      "Digital waiting room is only for DIGITAL mode enrollments"
    );
  }

  const paperAssigned = Boolean(enrollment.paperId);
  const releaseAuthorized =
    (exam.status === "RELEASED" || exam.status === "IN_PROGRESS") &&
    Boolean(exam.assignmentCommitment);
  const trustedTimeAuthorized = Boolean(
    tta &&
      tta.status === "AUTHORIZED" &&
      verifyTrustedTimeAuthorizationRecord(tta) &&
      now.getTime() >= exam.releaseTime.getTime()
  );
  const withinExamWindow =
    now.getTime() >= exam.startTime.getTime() &&
    now.getTime() <= exam.endTime.getTime();

  let blockingReason: string | null = null;
  if (!paperAssigned) {
    blockingReason = "PAPER_NOT_ASSIGNED";
  } else if (!releaseAuthorized) {
    blockingReason = "EXAM_NOT_RELEASED";
  } else if (!trustedTimeAuthorized) {
    blockingReason = "TRUSTED_TIME_NOT_AUTHORIZED";
  } else if (now.getTime() < exam.startTime.getTime()) {
    blockingReason = "EXAM_WINDOW_NOT_STARTED";
  } else if (now.getTime() > exam.endTime.getTime()) {
    blockingReason = "EXAM_WINDOW_CLOSED";
  }

  const canStart =
    paperAssigned &&
    releaseAuthorized &&
    trustedTimeAuthorized &&
    withinExamWindow &&
    (!attempt ||
      attempt.attemptStatus === "NOT_STARTED" ||
      attempt.attemptStatus === "IN_PROGRESS");

  return {
    examId: exam.id,
    examName: exam.name,
    examStatus: exam.status,
    scheduledStartTime: exam.startTime.toISOString(),
    scheduledEndTime: exam.endTime.toISOString(),
    releaseTime: exam.releaseTime.toISOString(),
    durationMinutes: exam.durationMinutes,
    serverTime: now.toISOString(),
    admissionStatus: enrollment.enrollmentStatus,
    deliveryMode: enrollment.deliveryMode,
    paperAssigned,
    releaseAuthorized,
    trustedTimeAuthorized,
    withinExamWindow,
    canStart,
    existingAttemptId: attempt?.id ?? null,
    existingAttemptStatus: attempt?.attemptStatus ?? null,
    blockingReason,
  };
}
