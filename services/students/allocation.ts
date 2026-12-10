import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

export class AllocationError extends Error {
  readonly status: 404 | 409 | 422;
  readonly code: string;

  constructor(status: 404 | 409 | 422, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Deterministic capacity-checked centre allocation.
 * If `preferredCentreId` is provided, verifies it exists and has remaining capacity.
 * Otherwise deterministically hashes `(examId, studentId)` across active centres with remaining capacity.
 * Associates the centre's Paper if papers have already been generated for `examId`.
 */
export async function allocateSingleEnrollment(params: {
  examId: string;
  studentId: string;
  preferredCentreId?: string;
}): Promise<{ centreId: string; centreCode: string; paperId: string | null }> {
  if (params.preferredCentreId) {
    const centre = await prisma.centre.findUnique({
      where: { id: params.preferredCentreId },
      select: { id: true, code: true, status: true, capacity: true },
    });
    if (!centre || centre.status !== "ACTIVE") {
      throw new AllocationError(
        404,
        "CENTRE_NOT_FOUND",
        "Preferred examination centre not found or inactive"
      );
    }
    const currentCount = await prisma.examEnrollment.count({
      where: {
        examId: params.examId,
        centreId: centre.id,
        enrollmentStatus: { not: "CANCELLED" },
      },
    });
    if (currentCount >= centre.capacity) {
      throw new AllocationError(
        409,
        "CENTRE_CAPACITY_FULL",
        `Centre ${centre.code} has reached its capacity (${centre.capacity})`
      );
    }
    const paper = await prisma.paper.findUnique({
      where: { examId_centreId: { examId: params.examId, centreId: centre.id } },
      select: { id: true },
    });
    return { centreId: centre.id, centreCode: centre.code, paperId: paper?.id ?? null };
  }

  const centres = await prisma.centre.findMany({
    where: { status: "ACTIVE" },
    orderBy: { code: "asc" },
    select: { id: true, code: true, capacity: true },
  });
  if (centres.length === 0) {
    throw new AllocationError(409, "NO_ACTIVE_CENTRES", "No active centres available");
  }

  const counts = await prisma.examEnrollment.groupBy({
    by: ["centreId"],
    where: {
      examId: params.examId,
      enrollmentStatus: { not: "CANCELLED" },
      centreId: { not: null },
    },
    _count: { _all: true },
  });
  const countMap = new Map(counts.map((c) => [c.centreId!, c._count._all]));

  const digest = crypto
    .createHash("sha256")
    .update(`${params.examId}:${params.studentId}`)
    .digest();
  const startIdx = digest.readUInt32BE(0) % centres.length;

  for (let offset = 0; offset < centres.length; offset++) {
    const candidate = centres[(startIdx + offset) % centres.length];
    const used = countMap.get(candidate.id) ?? 0;
    if (used < candidate.capacity) {
      const paper = await prisma.paper.findUnique({
        where: { examId_centreId: { examId: params.examId, centreId: candidate.id } },
        select: { id: true },
      });
      return {
        centreId: candidate.id,
        centreCode: candidate.code,
        paperId: paper?.id ?? null,
      };
    }
  }

  throw new AllocationError(
    409,
    "ALL_CENTRES_AT_CAPACITY",
    "All active centres have reached capacity for this examination"
  );
}

/**
 * Links generated centre papers to all active ExamEnrollments that lack a `paperId`
 * (or verifies paper bindings) before exam freeze.
 * Never mutates frozen paper assignments silently.
 */
export async function syncEnrollmentPapersForExam(params: {
  examId: string;
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
    select: { id: true, status: true },
  });
  if (!exam) {
    throw new AllocationError(404, "EXAM_NOT_FOUND", "Examination not found");
  }

  const papers = await prisma.paper.findMany({
    where: { examId: exam.id },
    select: { id: true, centreId: true },
  });
  if (papers.length === 0) {
    throw new AllocationError(
      409,
      "NO_PAPERS_GENERATED",
      "Cannot link student paper assignments before papers are generated"
    );
  }
  const paperByCentre = new Map(papers.map((p) => [p.centreId, p.id]));

  const enrollments = await prisma.examEnrollment.findMany({
    where: {
      examId: exam.id,
      enrollmentStatus: { not: "CANCELLED" },
      paperId: null,
      centreId: { not: null },
    },
    select: { id: true, centreId: true },
  });

  const now = new Date();
  let updatedCount = 0;
  for (const enr of enrollments) {
    const paperId = enr.centreId ? paperByCentre.get(enr.centreId) : undefined;
    if (!paperId) continue;
    await prisma.examEnrollment.update({
      where: { id: enr.id },
      data: {
        paperId,
        enrollmentStatus: "ALLOCATED",
        allocatedAt: now,
      },
    });
    updatedCount++;
  }

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    action: "SYNC_ENROLLMENT_PAPERS",
    resourceType: "Exam",
    resourceId: exam.id,
    outcome: "ALLOWED",
    metadata: { updatedCount },
  });

  return { examId: exam.id, updatedCount };
}
