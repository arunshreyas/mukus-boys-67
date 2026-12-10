import { prisma } from "@/lib/db/prisma";

export class DiscoveryError extends Error {
  readonly status: 404;
  readonly code: string;

  constructor(status: 404, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const PUBLIC_EXAM_SELECT = {
  id: true,
  name: true,
  description: true,
  deliveryMode: true,
  registrationOpenAt: true,
  registrationCloseAt: true,
  releaseTime: true,
  startTime: true,
  endTime: true,
  durationMinutes: true,
  status: true,
  questionCount: true,
} as const;

export async function listAvailableExamsForStudent(params: {
  studentUserId: string;
  page?: number;
  pageSize?: number;
  acceptingRegistrationOnly?: boolean;
}) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 20));
  const now = new Date();

  const where = {
    status: { notIn: ["DRAFT", "FAILED", "CANCELLED"] as const },
    ...(params.acceptingRegistrationOnly
      ? {
          AND: [
            {
              OR: [
                { registrationOpenAt: null },
                { registrationOpenAt: { lte: now } },
              ],
            },
            {
              OR: [
                { registrationCloseAt: null },
                { registrationCloseAt: { gte: now } },
              ],
            },
          ],
          endTime: { gt: now },
        }
      : {}),
  };

  const [exams, total, myEnrollments] = await Promise.all([
    prisma.exam.findMany({
      where: where as never,
      orderBy: { startTime: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: PUBLIC_EXAM_SELECT,
    }),
    prisma.exam.count({ where: where as never }),
    prisma.examEnrollment.findMany({
      where: { studentId: params.studentUserId },
      select: {
        examId: true,
        id: true,
        enrollmentStatus: true,
        deliveryMode: true,
        centreId: true,
      },
    }),
  ]);

  const enrollMap = new Map(myEnrollments.map((e) => [e.examId, e]));

  return {
    items: exams.map((exam) => {
      const enr = enrollMap.get(exam.id) ?? null;
      const openOk = !exam.registrationOpenAt || exam.registrationOpenAt <= now;
      const closeOk = !exam.registrationCloseAt || exam.registrationCloseAt >= now;
      const registrationOpen =
        openOk && closeOk && exam.status !== "CLOSED" && exam.status !== "CANCELLED";
      return {
        ...exam,
        maximumMarks: exam.questionCount,
        registrationOpen,
        enrollment: enr,
      };
    }),
    total,
    page,
    pageSize,
  };
}

export async function getStudentExamDetails(
  examId: string,
  studentUserId: string
) {
  const [exam, enrollment, result] = await Promise.all([
    prisma.exam.findUnique({
      where: { id: examId },
      select: PUBLIC_EXAM_SELECT,
    }),
    prisma.examEnrollment.findUnique({
      where: { studentId_examId: { studentId: studentUserId, examId } },
      select: {
        id: true,
        centreId: true,
        deliveryMode: true,
        enrollmentStatus: true,
        admissionRef: true,
        enrolledAt: true,
        allocatedAt: true,
        cancelledAt: true,
        centre: {
          select: { id: true, code: true, name: true, registeredLocation: true },
        },
      },
    }),
    prisma.examResult.findFirst({
      where: {
        studentId: studentUserId,
        examId,
        publicationStatus: "PUBLISHED",
        publishedAt: { not: null },
      },
      select: {
        id: true,
        score: true,
        maxScore: true,
        percentage: true,
        publishedAt: true,
      },
    }),
  ]);

  if (!exam || exam.status === "DRAFT") {
    throw new DiscoveryError(404, "EXAM_NOT_FOUND", "Examination not found");
  }

  const now = new Date();
  const openOk = !exam.registrationOpenAt || exam.registrationOpenAt <= now;
  const closeOk = !exam.registrationCloseAt || exam.registrationCloseAt >= now;

  return {
    ...exam,
    maximumMarks: exam.questionCount,
    registrationOpen:
      openOk && closeOk && exam.status !== "CLOSED" && exam.status !== "CANCELLED",
    instructions: [
      `Total questions: ${exam.questionCount} single-correct MCQs (1 mark each, no negative marking).`,
      `Duration: ${exam.durationMinutes} minutes.`,
      "Access is gated on authorised release and trusted-time verification.",
    ],
    enrollment,
    publishedResult: result,
  };
}

export async function listStudentEnrolledExams(
  studentUserId: string,
  filter: "all" | "upcoming" | "history"
) {
  const now = new Date();
  const enrollments = await prisma.examEnrollment.findMany({
    where: {
      studentId: studentUserId,
      ...(filter === "upcoming"
        ? {
            enrollmentStatus: { not: "CANCELLED" },
            exam: { endTime: { gt: now }, status: { notIn: ["CANCELLED", "CLOSED"] } },
          }
        : {}),
      ...(filter === "history"
        ? {
            OR: [
              { enrollmentStatus: { in: ["COMPLETED", "ATTENDED", "ABSENT", "CANCELLED"] } },
              { exam: { status: { in: ["CLOSED", "CANCELLED"] } } },
              { exam: { endTime: { lte: now } } },
            ],
          }
        : {}),
    },
    orderBy: { enrolledAt: "desc" },
    select: {
      id: true,
      deliveryMode: true,
      enrollmentStatus: true,
      admissionRef: true,
      enrolledAt: true,
      allocatedAt: true,
      cancelledAt: true,
      centre: {
        select: { id: true, code: true, name: true, registeredLocation: true },
      },
      exam: { select: PUBLIC_EXAM_SELECT },
      attempt: {
        select: {
          id: true,
          attemptStatus: true,
          startedAt: true,
          submittedAt: true,
        },
      },
      result: {
        where: { publicationStatus: "PUBLISHED", publishedAt: { not: null } },
        select: {
          id: true,
          score: true,
          maxScore: true,
          percentage: true,
          publishedAt: true,
        },
      },
    },
  });

  return enrollments;
}
