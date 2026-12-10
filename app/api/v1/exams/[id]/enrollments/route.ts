import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AllocationError,
  syncEnrollmentPapersForExam,
} from "@/services/students/allocation";
import { getExamPhysicalCountsSummary } from "@/services/students/physical-counts";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    await requireRole("TRUSTEE");
    const { id: examId } = await context.params;
    const url = new URL(req.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? "25")));

    const [items, total, byMode, byStatus, physicalSummary] = await Promise.all([
      prisma.examEnrollment.findMany({
        where: { examId },
        orderBy: { enrolledAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          studentId: true,
          centreId: true,
          paperId: true,
          deliveryMode: true,
          enrollmentStatus: true,
          admissionRef: true,
          enrolledAt: true,
          centre: { select: { code: true, name: true } },
        },
      }),
      prisma.examEnrollment.count({ where: { examId } }),
      prisma.examEnrollment.groupBy({
        by: ["deliveryMode"],
        where: { examId },
        _count: { _all: true },
      }),
      prisma.examEnrollment.groupBy({
        by: ["enrollmentStatus"],
        where: { examId },
        _count: { _all: true },
      }),
      getExamPhysicalCountsSummary(examId),
    ]);

    return NextResponse.json({
      items,
      total,
      page,
      pageSize,
      byMode: Object.fromEntries(byMode.map((m) => [m.deliveryMode, m._count._all])),
      byStatus: Object.fromEntries(
        byStatus.map((s) => [s.enrollmentStatus, s._count._all])
      ),
      physicalSummary,
      requestId,
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("TRUSTEE");
    const { id: examId } = await context.params;
    const synced = await syncEnrollmentPapersForExam({
      examId,
      actorId: actor.id,
      requestId,
    });
    return NextResponse.json({ ...synced, requestId });
  } catch (err) {
    if (err instanceof AllocationError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
