import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import {
  submitTrusteeApproval,
  TrusteeError,
} from "@/services/release/trustee-approval";

const ApprovalSchema = z.object({
  commitmentHash: z.string().length(64),
  signature: z.string().optional(),
  signingPublicKeyPem: z.string().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "TRUSTEE") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only TRUSTEE can submit approvals", requestId } },
        { status: 403 }
      );
    }

    const { id: examId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = ApprovalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const result = await submitTrusteeApproval({
      examId,
      trusteeId: actor.id,
      commitmentHash: parsed.data.commitmentHash,
      signature: parsed.data.signature,
      signingPublicKeyPem: parsed.data.signingPublicKeyPem,
      requestId,
    });

    return NextResponse.json({ ...result, requestId }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError || error instanceof TrusteeError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Approval failed", requestId } },
      { status: 500 }
    );
  }
}
