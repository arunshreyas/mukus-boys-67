import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { AllocationError } from "@/services/students/allocation";
import {
  EnrollmentError,
  enrollStudentInExam,
} from "@/services/students/enrollment";

const EnrollSchema = z.object({
  preferredCentreId: z.string().min(1).optional(),
  deliveryMode: z.enum(["DIGITAL", "PHYSICAL"]).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const { id: examId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = EnrollSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const enrollment = await enrollStudentInExam({
      studentUserId: actor.id,
      examId,
      preferredCentreId: parsed.data.preferredCentreId,
      deliveryMode: parsed.data.deliveryMode,
      requestId,
    });
    return NextResponse.json({ enrollment, requestId }, { status: 201 });
  } catch (err) {
    if (err instanceof EnrollmentError || err instanceof AllocationError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
