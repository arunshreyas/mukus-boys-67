import { requireCentreRuntimeOperator } from "@/lib/auth/centre-runtime-auth";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError } from "@/lib/auth/auth-service";
import {
  acknowledgeCentrePackage,
  DistributionError,
} from "@/services/distribution/distribution-service";

const AckSchema = z.object({
  verified: z.boolean(),
  packageId: z.string().min(1).optional(),
  failureReason: z.string().max(500).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireCentreRuntimeOperator(req);
    if (actor.role !== "CENTRE_OPERATOR" || !actor.centreId) {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only assigned CENTRE_OPERATOR can acknowledge own package", requestId } },
        { status: 403 }
      );
    }

    const { examId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = AckSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const distribution = await acknowledgeCentrePackage({
      examId,
      centreId: actor.centreId,
      actorId: actor.id,
      verified: parsed.data.verified,
      packageId: parsed.data.packageId,
      failureReason: parsed.data.failureReason,
      requestId,
    });

    return NextResponse.json({ distribution, requestId });
  } catch (error) {
    if (error instanceof AuthError || error instanceof DistributionError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Acknowledgement failed", requestId } },
      { status: 500 }
    );
  }
}
