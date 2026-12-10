import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

export class AdmissionError extends Error {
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

export async function getStudentAdmissionCard(
  studentUserId: string,
  examId: string
) {
  const enrollment = await prisma.examEnrollment.findUnique({
    where: { studentId_examId: { studentId: studentUserId, examId } },
    include: {
      student: {
        select: {
          id: true,
          name: true,
          studentProfile: {
            select: { registrationCode: true, institution: true },
          },
        },
      },
      centre: {
        select: { id: true, code: true, name: true, registeredLocation: true },
      },
      exam: {
        select: {
          id: true,
          name: true,
          startTime: true,
          endTime: true,
          durationMinutes: true,
          questionCount: true,
        },
      },
    },
  });

  if (!enrollment) {
    throw new AdmissionError(
      404,
      "ENROLLMENT_NOT_FOUND",
      "No enrollment found for this examination"
    );
  }

  const reportingTime = new Date(
    enrollment.exam.startTime.getTime() - 30 * 60 * 1000
  );

  // Never expose question content or paper assignment secrets in admission records
  return {
    admissionRef: enrollment.admissionRef,
    enrollmentId: enrollment.id,
    admissionStatus: enrollment.enrollmentStatus,
    studentId: enrollment.studentId,
    studentName: enrollment.student.name,
    registrationCode: enrollment.student.studentProfile?.registrationCode ?? null,
    examId: enrollment.exam.id,
    examName: enrollment.exam.name,
    deliveryMode: enrollment.deliveryMode,
    assignedCentre: enrollment.centre,
    examDate: enrollment.exam.startTime.toISOString().slice(0, 10),
    reportingTime: reportingTime.toISOString(),
    startTime: enrollment.exam.startTime.toISOString(),
    endTime: enrollment.exam.endTime.toISOString(),
    durationMinutes: enrollment.exam.durationMinutes,
    instructions: [
      `Report at least 30 minutes before ${enrollment.exam.startTime.toISOString()}.`,
      `Examination duration: ${enrollment.exam.durationMinutes} minutes for ${enrollment.exam.questionCount} questions.`,
      "Present this admission reference for identity verification.",
    ],
  };
}

export async function listCentreStudentsForExam(examId: string, centreId: string) {
  return prisma.examEnrollment.findMany({
    where: {
      examId,
      centreId,
      enrollmentStatus: { not: "CANCELLED" },
    },
    orderBy: { enrolledAt: "asc" },
    select: {
      id: true,
      studentId: true,
      deliveryMode: true,
      enrollmentStatus: true,
      admissionRef: true,
      attendanceStatus: true,
      attendedAt: true,
      student: {
        select: {
          id: true,
          name: true,
          studentProfile: {
            select: { registrationCode: true },
          },
        },
      },
    },
  });
}

export async function recordCentreAttendance(params: {
  examId: string;
  centreId: string;
  actorId: string;
  entries: Array<{ enrollmentId: string; attendanceStatus: "PRESENT" | "ABSENT" }>;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const now = new Date();
  let updated = 0;

  for (const entry of params.entries) {
    const enr = await prisma.examEnrollment.findUnique({
      where: { id: entry.enrollmentId },
      select: { id: true, examId: true, centreId: true, enrollmentStatus: true },
    });
    if (!enr || enr.examId !== params.examId) {
      throw new AdmissionError(
        404,
        "ENROLLMENT_NOT_FOUND",
        `Enrollment ${entry.enrollmentId} not found in exam`
      );
    }
    if (enr.centreId !== params.centreId) {
      throw new AdmissionError(
        403,
        "CROSS_CENTRE_ATTENDANCE_FORBIDDEN",
        "Centre operator cannot mark attendance for another centre's student"
      );
    }

    await prisma.examEnrollment.update({
      where: { id: enr.id },
      data: {
        attendanceStatus: entry.attendanceStatus,
        attendedAt: entry.attendanceStatus === "PRESENT" ? now : null,
        enrollmentStatus:
          entry.attendanceStatus === "PRESENT" ? "ATTENDED" : "ABSENT",
      },
    });
    updated++;
  }

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: "CENTRE_OPERATOR",
    action: "CENTRE_RECORD_ATTENDANCE",
    resourceType: "Exam",
    resourceId: params.examId,
    outcome: "ALLOWED",
    metadata: { centreId: params.centreId, updatedCount: updated },
  });

  return { examId: params.examId, centreId: params.centreId, updated };
}
