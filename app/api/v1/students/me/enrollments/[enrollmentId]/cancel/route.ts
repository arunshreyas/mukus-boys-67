import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  cancelStudentEnrollment,
  EnrollmentError,
} from "@/services/students/enrollment";

export async function POST(
  _req: Request,
  context: { params: Promise<{ enrollmentId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { enrollmentId } = await context.params;
    const enrollment = await cancelStudentEnrollment({
      studentUserId: actor.id,
      enrollmentId,
      requestId,
    });
    return NextResponse.json({ enrollment, requestId });
  } catch (err) {
    if (err instanceof EnrollmentError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
