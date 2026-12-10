import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/auth-service";
import { apiError, handleApiError } from "@/lib/validation/api";
import {
  confirmCentreCandidateIdentity,
  reassignCandidateSeat,
} from "@/services/candidates/roster-service";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("CONFIRM_IDENTITY"),
    candidateId: z.string().min(1),
    attendanceStatus: z.enum(["PRESENT", "ABSENT"]),
  }),
  z.object({
    action: z.literal("REASSIGN_SEAT"),
    candidateId: z.string().min(1),
    targetSeatNumber: z.number().int().min(1).max(50),
    reason: z.string().trim().max(240).optional(),
  }),
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return apiError(403, "CENTRE_REQUIRED", "Centre operator has no assigned centre", requestId);
    }
    const { examId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = ActionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    if (parsed.data.action === "CONFIRM_IDENTITY") {
      const updated = await confirmCentreCandidateIdentity({
        examId,
        centreId: actor.centreId,
        candidateId: parsed.data.candidateId,
        attendanceStatus: parsed.data.attendanceStatus,
        actorId: actor.id,
        requestId,
      });
      return NextResponse.json({ candidate: updated, requestId });
    }

    const updated = await reassignCandidateSeat({
      examId,
      centreId: actor.centreId,
      candidateId: parsed.data.candidateId,
      targetSeatNumber: parsed.data.targetSeatNumber,
      actorId: actor.id,
      reason: parsed.data.reason,
      requestId,
    });
    return NextResponse.json({ candidate: updated, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
