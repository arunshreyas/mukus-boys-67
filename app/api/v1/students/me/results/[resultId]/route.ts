import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AnalyticsError,
  getPublishedStudentResultDetail,
} from "@/services/students/analytics";

export async function GET(
  _req: Request,
  context: { params: Promise<{ resultId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { resultId } = await context.params;
    const result = await getPublishedStudentResultDetail(actor.id, resultId);
    return NextResponse.json({ result, requestId });
  } catch (err) {
    if (err instanceof AnalyticsError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
