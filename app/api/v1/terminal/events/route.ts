import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, handleApiError } from "@/lib/validation/api";
import { recordCandidateSessionEvent } from "@/services/terminal/terminal-engine";

const EventSchema = z.object({
  eventType: z.string().min(2).max(64),
  clientTimestamp: z.coerce.date().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) {
      return apiError(401, "UNAUTHENTICATED", "Workstation Bearer session token required", requestId);
    }
    const body = await req.json().catch(() => null);
    const parsed = EventSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }
    const out = await recordCandidateSessionEvent({
      sessionToken: auth.slice(7).trim(),
      eventType: parsed.data.eventType,
      clientTimestamp: parsed.data.clientTimestamp,
      metadata: parsed.data.metadata,
    });
    return NextResponse.json({ ...out, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
