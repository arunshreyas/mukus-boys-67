import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    await requirePermission("exams:configure");
    const { id } = await context.params;

    const exam = await prisma.exam.findUnique({
      where: { id },
      select: { id: true, status: true, activeGenerationRunId: true },
    });
    if (!exam) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    const [activeRun, jobs] = await Promise.all([
      exam.activeGenerationRunId
        ? prisma.generationRun.findUnique({ where: { id: exam.activeGenerationRunId } })
        : null,
      prisma.generationJob.findMany({
        where: { examId: id },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);

    return NextResponse.json({
      examId: exam.id,
      examStatus: exam.status,
      activeRun,
      jobs,
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
