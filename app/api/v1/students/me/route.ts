import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { getStudentMeSummary } from "@/services/auth/student-registration";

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
