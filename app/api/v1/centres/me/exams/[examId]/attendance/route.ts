import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  listCentreStudentsForExam,
} from "@/services/students/admission";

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

export async function POST() {
  return NextResponse.json(
    {
      error: {
        code: "LEGACY_ENROLLMENT_RETIRED",
        message: "Legacy enrollment attendance is retired. Use /api/v1/centres/me/exams/:examId/roster/manage.",
        requestId: crypto.randomUUID(),
      },
    },
    { status: 403 }
  );
}
