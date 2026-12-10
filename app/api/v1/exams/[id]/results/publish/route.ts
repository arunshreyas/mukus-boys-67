import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requireRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import {
  PublicationError,
  publishExamResults,
} from "@/services/evaluation/publication";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;
  try {
    const actor = await requireRole("TRUSTEE");
    const exam = await prisma.exam.findUnique({ where: { id: examId }, select: { endTime: true } });
    if (!exam) return apiError(404, "EXAM_NOT_FOUND", "Examination not found", requestId);
    if (new Date() < exam.endTime) {
      return apiError(409, "EXAM_IN_PROGRESS", "Results can be published after the examination ends", requestId);
    }
    const pendingCentre = await prisma.examCentre.findFirst({
      where: {
        examId,
        centre: {
          examCandidates: { some: { examId, eligibilityStatus: "ELIGIBLE" } },
          centreExamRuntimes: { none: { examId, status: "SYNCED" } },
        },
      },
      select: { id: true },
    });
    if (pendingCentre) {
      return apiError(409, "CENTRE_SYNC_PENDING", "Wait for confirmed synchronisation from centres with eligible candidates", requestId);
    }
    const result = await publishExamResults({
      examId,
      actorId: actor.id,
      requestId,
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (err) {
    await telemetry.log({
      statusCode:
        err instanceof PublicationError
          ? err.status
          : err && typeof err === "object" && "status" in err
          ? Number(err.status)
          : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
      examId,
    });
    if (err instanceof PublicationError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
