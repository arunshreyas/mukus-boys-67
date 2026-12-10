import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { listCentreStudentsForExam } from "@/services/students/admission";
import { getCentrePhysicalStudentCounts } from "@/services/students/physical-counts";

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
    const [students, physicalCounts] = await Promise.all([
      listCentreStudentsForExam(examId, actor.centreId),
      getCentrePhysicalStudentCounts(examId, actor.centreId),
    ]);
    return NextResponse.json({ students, physicalCounts, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
