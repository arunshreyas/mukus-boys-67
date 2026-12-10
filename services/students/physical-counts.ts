import { prisma } from "@/lib/db/prisma";

export interface CentrePhysicalCounts {
  examId: string;
  centreId: string;
  centreCode: string;
  registeredCount: number;
  confirmedCount: number;
  allocatedCount: number;
  cancelledCount: number;
  expectedAttendance: number;
  requiredCopies: number;
  reserveCopiesPolicy: number;
  totalWithReserve: number;
}

export async function getCentrePhysicalStudentCounts(
  examId: string,
  centreId: string
): Promise<CentrePhysicalCounts> {
  const [centre, grouped] = await Promise.all([
    prisma.centre.findUniqueOrThrow({
      where: { id: centreId },
      select: { id: true, code: true, reserveCopiesPolicy: true },
    }),
    prisma.examEnrollment.groupBy({
      by: ["enrollmentStatus"],
      where: {
        examId,
        centreId,
        deliveryMode: "PHYSICAL",
      },
      _count: { _all: true },
    }),
  ]);

  const byStatus = new Map(grouped.map((g) => [g.enrollmentStatus, g._count._all]));
  const registeredCount = byStatus.get("REGISTERED") ?? 0;
  const confirmedCount = byStatus.get("CONFIRMED") ?? 0;
  const allocatedCount = byStatus.get("ALLOCATED") ?? 0;
  const attendedCount = byStatus.get("ATTENDED") ?? 0;
  const completedCount = byStatus.get("COMPLETED") ?? 0;
  const absentCount = byStatus.get("ABSENT") ?? 0;
  const cancelledCount = byStatus.get("CANCELLED") ?? 0;

  const expectedAttendance =
    registeredCount +
    confirmedCount +
    allocatedCount +
    attendedCount +
    completedCount +
    absentCount;

  const reserveCopiesPolicy = centre.reserveCopiesPolicy;
  return {
    examId,
    centreId: centre.id,
    centreCode: centre.code,
    registeredCount,
    confirmedCount,
    allocatedCount,
    cancelledCount,
    expectedAttendance,
    requiredCopies: expectedAttendance,
    reserveCopiesPolicy,
    totalWithReserve: expectedAttendance + reserveCopiesPolicy,
  };
}

export async function getExamPhysicalCountsSummary(examId: string) {
  const grouped = await prisma.examEnrollment.groupBy({
    by: ["centreId", "enrollmentStatus"],
    where: { examId, deliveryMode: "PHYSICAL", centreId: { not: null } },
    _count: { _all: true },
  });

  const activeByCentre = new Map<string, number>();
  let totalExpected = 0;
  let totalCancelled = 0;

  for (const row of grouped) {
    if (!row.centreId) continue;
    if (row.enrollmentStatus === "CANCELLED") {
      totalCancelled += row._count._all;
    } else {
      activeByCentre.set(
        row.centreId,
        (activeByCentre.get(row.centreId) ?? 0) + row._count._all
      );
      totalExpected += row._count._all;
    }
  }

  return {
    examId,
    centresWithPhysicalStudents: activeByCentre.size,
    totalExpectedPhysicalStudents: totalExpected,
    totalCancelledPhysicalEnrollments: totalCancelled,
  };
}
