import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  getStudentMeSummary,
  updateStudentProfile,
} from "@/services/auth/student-registration";

const UpdateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  institution: z.string().max(160).nullable().optional(),
  academicGrade: z.string().max(64).nullable().optional(),
});

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const summary = await getStudentMeSummary(actor.id);

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_STUDENT_ME",
      resourceType: "StudentProfile",
      resourceId: summary.profile?.id ?? actor.id,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      user: {
        id: actor.id,
        email: actor.email,
        name: actor.name,
        role: actor.role,
        status: actor.status,
      },
      ...summary,
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function PATCH(req: Request) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const body = await req.json().catch(() => null);
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const profile = await updateStudentProfile({
      studentUserId: actor.id,
      fullName: parsed.data.fullName,
      institution: parsed.data.institution,
      academicGrade: parsed.data.academicGrade,
      requestId,
    });
    return NextResponse.json({ profile, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
