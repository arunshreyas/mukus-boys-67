import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { apiError, handleApiError } from "@/lib/validation/api";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    await requireAnyRole(["ADMIN", "TRUSTEE", "INVESTIGATOR"]);
    const { id } = await context.params;
    const report = await validateExamPaperBatchIndependently(id);
    return NextResponse.json(report);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Exam not found")) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }
    return handleApiError(err, requestId);
  }
}
