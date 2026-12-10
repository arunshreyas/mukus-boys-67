import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { apiError, handleApiError } from "@/lib/validation/api";
import { getCandidateAttemptQuestions } from "@/services/terminal/terminal-engine";

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const auth = req.headers.get("authorization") ?? "";
    if (!auth.startsWith("Bearer ")) {
      return apiError(401, "UNAUTHENTICATED", "Workstation Bearer session token required", requestId);
    }
    const data = await getCandidateAttemptQuestions({
      sessionToken: auth.slice(7).trim(),
    });
    return NextResponse.json({ ...data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
