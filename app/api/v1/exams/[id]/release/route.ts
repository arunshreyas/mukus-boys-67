import { requireCentreRuntimeOperator } from "@/lib/auth/centre-runtime-auth";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { AuthError } from "@/lib/auth/auth-service";
import {
  authorizeCentreRelease,
  ReleaseError,
} from "@/services/release/release-orchestrator";
import { TimeAuthorityError } from "@/services/time-authority/tta-service";
import { TrusteeError } from "@/services/release/trustee-approval";

const ReleaseRequestSchema = z.object({
  channel: z.enum(["ONLINE_API", "OFFLINE_SMS_COMPACT"]).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;
  try {
    const actor = await requireCentreRuntimeOperator(req);
    if (actor.role !== "CENTRE_OPERATOR" || !actor.centreId) {
      await telemetry.log({
        statusCode: 403,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "FORBIDDEN",
        examId,
        centreId: actor.centreId,
      });
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only an assigned CENTRE_OPERATOR can request centre release", requestId } },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = ReleaseRequestSchema.safeParse(body);
    if (!parsed.success) {
      await telemetry.log({
        statusCode: 422,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "VALIDATION_ERROR",
        examId,
        centreId: actor.centreId,
      });
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const release = await authorizeCentreRelease({
      examId,
      centreId: actor.centreId,
      actorId: actor.id,
      channel: parsed.data.channel,
      requestId,
    });

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
      centreId: actor.centreId,
    });

    return NextResponse.json({ release, requestId }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    await telemetry.log({
      statusCode:
        error instanceof AuthError ||
        error instanceof ReleaseError ||
        error instanceof TimeAuthorityError ||
        error instanceof TrusteeError
          ? error.status
          : 500,
      outcome: "DENIED",
      reasonCode: error instanceof Error ? error.message : "ERROR",
      examId,
    });
    if (
      error instanceof AuthError ||
      error instanceof ReleaseError ||
      error instanceof TimeAuthorityError ||
      error instanceof TrusteeError
    ) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Release failed", requestId } },
      { status: 500 }
    );
  }
}
