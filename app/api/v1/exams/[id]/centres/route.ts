import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { handleApiError } from "@/lib/validation/api";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    await requirePermission("exams:configure");
    const { id } = await context.params;

    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") ?? "1") || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get("pageSize") ?? "20") || 20));

    const [total, items] = await Promise.all([
      prisma.examCentre.count({ where: { examId: id } }),
      prisma.examCentre.findMany({
        where: { examId: id },
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { centre: { code: "asc" } },
        select: {
          id: true,
          assignmentStatus: true,
          centre: {
            select: {
              id: true,
              code: true,
              name: true,
              registeredLocation: true,
              connectivityStatus: true,
              connectivitySource: true,
            },
          },
        },
      }),
    ]);

    return NextResponse.json({ examId: id, page, pageSize, total, items });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("exams:configure");
    const { id: examId } = await context.params;
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      select: { id: true, status: true },
    });
    if (!exam) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Exam not found", requestId } },
        { status: 404 }
      );
    }
    const centres = await prisma.centre.findMany({
      where: { status: "ACTIVE" },
      select: { id: true },
    });
    const res = await prisma.examCentre.createMany({
      data: centres.map((c) => ({
        examId,
        centreId: c.id,
        assignmentStatus: "ASSIGNED",
      })),
      skipDuplicates: true,
    });
    return NextResponse.json({
      examId,
      assignedAdded: res.count,
      totalActiveCentres: centres.length,
      actorId: actor.id,
      requestId,
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
