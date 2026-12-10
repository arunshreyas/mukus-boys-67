import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AttemptError,
  recordSessionEvent,
} from "@/services/attempts/attempt-engine";

const EventSchema = z.object({
  eventType: z.string().min(1).max(64),
  clientTimestamp: z.string().datetime().optional(),
  metadata: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { attemptId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = EventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const event = await recordSessionEvent({
      studentUserId: actor.id,
      attemptId,
      eventType: parsed.data.eventType,
      clientTimestamp: parsed.data.clientTimestamp
        ? new Date(parsed.data.clientTimestamp)
        : undefined,
      metadata: parsed.data.metadata,
    });
    return NextResponse.json({ event, requestId }, { status: 201 });
  } catch (err) {
    if (err instanceof AttemptError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
