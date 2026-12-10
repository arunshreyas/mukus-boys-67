import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  PublicationError,
  publishExamResults,
} from "@/services/evaluation/publication";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;
  try {
    const actor = await requireRole("TRUSTEE");
    const result = await publishExamResults({
      examId,
      actorId: actor.id,
      requestId,
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (err) {
    await telemetry.log({
      statusCode:
        err instanceof PublicationError
          ? err.status
          : err && typeof err === "object" && "status" in err
          ? Number(err.status)
          : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
      examId,
    });
    if (err instanceof PublicationError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
