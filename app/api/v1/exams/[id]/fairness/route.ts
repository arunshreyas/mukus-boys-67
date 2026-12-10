import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    await requireAnyRole(["ADMIN", "TRUSTEE", "INVESTIGATOR"]);
    const { id } = await context.params;

    const exam = await prisma.exam.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        status: true,
        fairnessThreshold: true,
        activeGenerationRunId: true,
      },
    });
    if (!exam) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    const reports = exam.activeGenerationRunId
      ? await prisma.fairnessReport.findMany({
          where: { generationRunId: exam.activeGenerationRunId },
          orderBy: { abilityLevel: "asc" },
        })
      : [];

    return NextResponse.json({
      examId: exam.id,
      status: exam.status,
      fairnessThreshold: exam.fairnessThreshold,
      activeGenerationRunId: exam.activeGenerationRunId,
      disclaimer:
        "Synthetic difficulty parameters demonstrate the logistic fairness model and do not establish empirical academic calibration.",
      reports,
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
