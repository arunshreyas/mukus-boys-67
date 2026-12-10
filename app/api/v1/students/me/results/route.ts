import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { listPublishedStudentResults } from "@/services/students/analytics";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const results = await listPublishedStudentResults(actor.id);
    return NextResponse.json({ results, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
