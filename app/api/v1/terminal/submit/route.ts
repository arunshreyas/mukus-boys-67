import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { apiError, handleApiError } from "@/lib/validation/api";
import { submitCandidateAttempt } from "@/services/terminal/terminal-engine";

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) {
      return apiError(401, "UNAUTHENTICATED", "Workstation Bearer session token required", requestId);
    }
    const body = (await req.json().catch(() => ({}))) as { reason?: string };
    const receipt = await submitCandidateAttempt({
      sessionToken: auth.slice(7).trim(),
      reason: typeof body?.reason === "string" ? body.reason : undefined,
      requestId,
    });
    return NextResponse.json({ receipt, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
