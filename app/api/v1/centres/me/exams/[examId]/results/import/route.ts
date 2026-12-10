import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  importPhysicalResultCsvBatch,
  PhysicalResultError,
} from "@/services/evaluation/physical-results";

const BatchImportSchema = z.object({
  csvText: z.string().min(10).max(500_000),
  dryRun: z.boolean().optional().default(false),
});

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
    const parsed = BatchImportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const summary = await importPhysicalResultCsvBatch({
      examId,
      centreId: actor.centreId,
      operatorId: actor.id,
      csvText: parsed.data.csvText,
      dryRun: parsed.data.dryRun,
      requestId,
    });
    return NextResponse.json({ ...summary, requestId });
  } catch (err) {
    if (err instanceof PhysicalResultError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
