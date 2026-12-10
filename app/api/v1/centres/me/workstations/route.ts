import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/auth-service";
import { apiError, handleApiError } from "@/lib/validation/api";
import {
  listCentreWorkstations,
  rotateWorkstationCredential,
} from "@/services/workstations/workstation-service";

const RotateSchema = z.object({
  workstationId: z.string().min(1),
});

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return apiError(403, "CENTRE_REQUIRED", "Centre operator has no assigned centre", requestId);
    }
    const examId = req.nextUrl.searchParams.get("examId") ?? undefined;
    const items = await listCentreWorkstations({
      centreId: actor.centreId,
      examId,
    });
    return NextResponse.json({ centreId: actor.centreId, total: items.length, items, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return apiError(403, "CENTRE_REQUIRED", "Centre operator has no assigned centre", requestId);
    }
    const body = await req.json().catch(() => null);
    const parsed = RotateSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }
    const rotated = await rotateWorkstationCredential({
      workstationId: parsed.data.workstationId,
      centreId: actor.centreId,
      actorId: actor.id,
      requestId,
    });
    return NextResponse.json({ ...rotated, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
