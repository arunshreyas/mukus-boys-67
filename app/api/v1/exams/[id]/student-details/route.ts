import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  DiscoveryError,
  getStudentExamDetails,
} from "@/services/students/discovery";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { id: examId } = await context.params;
    const details = await getStudentExamDetails(examId, actor.id);
    return NextResponse.json({ exam: details, requestId });
  } catch (err) {
    if (err instanceof DiscoveryError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
