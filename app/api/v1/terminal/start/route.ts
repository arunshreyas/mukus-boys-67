import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { apiError, handleApiError } from "@/lib/validation/api";
import { startOrResumeCandidateAttempt } from "@/services/terminal/terminal-engine";

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) {
      return apiError(401, "UNAUTHENTICATED", "Workstation Bearer session token required", requestId);
    }
    const body = (await req.json().catch(() => ({}))) as { shuffleQuestionOrder?: boolean };
    const attempt = await startOrResumeCandidateAttempt({
      sessionToken: auth.slice(7).trim(),
      shuffleQuestionOrder: Boolean(body?.shuffleQuestionOrder),
      requestId,
    });
    return NextResponse.json({ attempt, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
