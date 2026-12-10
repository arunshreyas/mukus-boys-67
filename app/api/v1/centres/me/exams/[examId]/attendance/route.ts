import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  AdmissionError,
  listCentreStudentsForExam,
  recordCentreAttendance,
} from "@/services/students/admission";

const AttendanceSchema = z.object({
  entries: z
    .array(
      z.object({
        enrollmentId: z.string().min(1),
        attendanceStatus: z.enum(["PRESENT", "ABSENT"]),
      })
    )
    .min(1)
    .max(500),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return NextResponse.json(
        { error: { code: "CENTRE_REQUIRED", message: "No centre assigned", requestId } },
        { status: 403 }
      );
    }
    const { examId } = await context.params;
    const records = await listCentreStudentsForExam(examId, actor.centreId);
    return NextResponse.json({ records, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return NextResponse.json(
        { error: { code: "CENTRE_REQUIRED", message: "No centre assigned", requestId } },
        { status: 403 }
      );
    }
    const { examId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = AttendanceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const result = await recordCentreAttendance({
      examId,
      centreId: actor.centreId,
      actorId: actor.id,
      entries: parsed.data.entries,
      requestId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (err) {
    if (err instanceof AdmissionError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
