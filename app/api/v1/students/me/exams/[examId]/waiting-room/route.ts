import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  getDigitalWaitingRoomStatus,
  WaitingRoomError,
} from "@/services/attempts/waiting-room";

export async function GET(
  _req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { examId } = await context.params;
    const waitingRoom = await getDigitalWaitingRoomStatus({
      studentUserId: actor.id,
      examId,
    });
    return NextResponse.json({ waitingRoom, requestId });
  } catch (err) {
    if (err instanceof WaitingRoomError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
