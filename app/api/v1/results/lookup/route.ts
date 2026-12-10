import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, handleApiError } from "@/lib/validation/api";
import { lookupPublishedCandidateResult } from "@/services/terminal/terminal-engine";

const LookupSchema = z.object({
  examId: z.string().min(1),
  rollNumber: z.string().trim().min(2).max(64),
  lookupCode: z.string().trim().min(4).max(64),
});

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const body = await req.json().catch(() => null);
    const parsed = LookupSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }
    const result = await lookupPublishedCandidateResult(parsed.data);
    return NextResponse.json({ result, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
