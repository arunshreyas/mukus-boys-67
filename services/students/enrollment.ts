import crypto from "node:crypto";
import type { ExamMode } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { allocateSingleEnrollment } from "@/services/students/allocation";

export class EnrollmentError extends Error {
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

export async function enrollStudentInExam(params: {
  studentUserId: string;
  examId: string;
  preferredCentreId?: string;
  deliveryMode?: ExamMode;
  requestId?: string;
  nowOverrideForTest?: Date;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const now = params.nowOverrideForTest ?? new Date();

  const [student, exam] = await Promise.all([
    prisma.user.findUnique({
      where: { id: params.studentUserId },
      include: { studentProfile: true },
    }),
    prisma.exam.findUnique({
      where: { id: params.examId },
    }),
  ]);

  if (!student || student.role !== "STUDENT" || student.status !== "ACTIVE") {
    throw new EnrollmentError(
      403,
      "STUDENT_INACTIVE",
      "Only ACTIVE STUDENT accounts may register for examinations"
    );
  }
  if (!student.studentProfile || !student.studentProfile.profileCompleted) {
    throw new EnrollmentError(
      422,
      "PROFILE_INCOMPLETE",
      "Complete student profile before registering for examinations"
    );
  }
  if (!exam) {
    throw new EnrollmentError(404, "EXAM_NOT_FOUND", "Examination not found");
  }
  if (
    exam.status === "DRAFT" ||
    exam.status === "CANCELLED" ||
    exam.status === "CLOSED" ||
    exam.status === "FAILED"
  ) {
    throw new EnrollmentError(
      409,
      "EXAM_NOT_OPEN_FOR_REGISTRATION",
      `Cannot register for examination in status ${exam.status}`
    );
  }
  if (exam.registrationOpenAt && now.getTime() < exam.registrationOpenAt.getTime()) {
    throw new EnrollmentError(
      409,
      "REGISTRATION_NOT_OPEN",
      `Registration opens at ${exam.registrationOpenAt.toISOString()}`
    );
  }
  if (exam.registrationCloseAt && now.getTime() > exam.registrationCloseAt.getTime()) {
    throw new EnrollmentError(
      409,
      "REGISTRATION_CLOSED",
      `Registration closed at ${exam.registrationCloseAt.toISOString()}`
    );
  }

  const existing = await prisma.examEnrollment.findUnique({
    where: {
      studentId_examId: { studentId: student.id, examId: exam.id },
    },
  });
  if (existing) {
    throw new EnrollmentError(
      409,
      "DUPLICATE_ENROLLMENT",
      "Student is already enrolled in this examination"
    );
  }

  const mode: ExamMode = params.deliveryMode ?? exam.deliveryMode;
  const allocated = await allocateSingleEnrollment({
    examId: exam.id,
    preferredCentreId: params.preferredCentreId,
    studentId: student.id,
  });

  const admissionRef = `ADM-${exam.id.slice(-6).toUpperCase()}-${allocated.centreCode}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;

  const enrollment = await prisma.examEnrollment.create({
    data: {
      studentId: student.id,
      examId: exam.id,
      centreId: allocated.centreId,
      paperId: allocated.paperId,
      deliveryMode: mode,
      status: "ENROLLED",
      enrollmentStatus: allocated.paperId ? "ALLOCATED" : "CONFIRMED",
      admissionRef,
      allocatedAt: now,
      enrolledAt: now,
    },
    include: {
      centre: { select: { id: true, code: true, name: true, registeredLocation: true } },
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: student.id,
    actorRole: "STUDENT",
    action: "STUDENT_EXAM_ENROLLED",
    resourceType: "ExamEnrollment",
    resourceId: enrollment.id,
    outcome: "ALLOWED",
    metadata: {
      examId: exam.id,
      centreId: allocated.centreId,
      deliveryMode: mode,
    },
  });

  return enrollment;
}

export async function cancelStudentEnrollment(params: {
  studentUserId: string;
  enrollmentId: string;
  requestId?: string;
  nowOverrideForTest?: Date;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const now = params.nowOverrideForTest ?? new Date();

  const enrollment = await prisma.examEnrollment.findUnique({
    where: { id: params.enrollmentId },
    include: { exam: true, attempt: true },
  });
  if (!enrollment) {
    throw new EnrollmentError(404, "ENROLLMENT_NOT_FOUND", "Enrollment not found");
  }
  if (enrollment.studentId !== params.studentUserId) {
    throw new EnrollmentError(
      403,
      "FORBIDDEN",
      "Cannot cancel another student's enrollment"
    );
  }
  if (enrollment.enrollmentStatus === "CANCELLED") {
    return enrollment;
  }
  if (enrollment.attempt) {
    throw new EnrollmentError(
      409,
      "ATTEMPT_ALREADY_EXISTS",
      "Cannot cancel enrollment after an examination attempt has started"
    );
  }
  if (
    enrollment.exam.status === "FROZEN" ||
    enrollment.exam.status === "ENCRYPTED" ||
    enrollment.exam.status === "DISTRIBUTED" ||
    enrollment.exam.status === "RELEASED" ||
    enrollment.exam.status === "IN_PROGRESS" ||
    enrollment.exam.status === "CLOSED"
  ) {
    throw new EnrollmentError(
      409,
      "CANCELLATION_WINDOW_CLOSED",
      `Cannot cancel enrollment once exam is ${enrollment.exam.status}`
    );
  }

  const cancelled = await prisma.examEnrollment.update({
    where: { id: enrollment.id },
    data: {
      status: "CANCELLED",
      enrollmentStatus: "CANCELLED",
      cancelledAt: now,
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.studentUserId,
    actorRole: "STUDENT",
    action: "STUDENT_EXAM_ENROLLMENT_CANCELLED",
    resourceType: "ExamEnrollment",
    resourceId: cancelled.id,
    outcome: "ALLOWED",
    metadata: { examId: enrollment.examId },
  });

  return cancelled;
}
