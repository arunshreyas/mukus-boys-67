import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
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
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "CENTRE_OPERATOR" || !actor.centreId) {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only an assigned CENTRE_OPERATOR can request centre release", requestId } },
        { status: 403 }
      );
    }

    const { id: examId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const parsed = ReleaseRequestSchema.safeParse(body);
    if (!parsed.success) {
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

    return NextResponse.json({ release, requestId });
  } catch (error) {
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
