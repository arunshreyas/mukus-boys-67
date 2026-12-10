import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import {
  CredentialError,
  revokeCentreCredential,
} from "@/services/credentials/centre-credentials";

const RevokeSchema = z.object({
  reason: z.string().min(3).max(500),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; credentialId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "TRUSTEE") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only TRUSTEE can revoke centre credentials", requestId } },
        { status: 403 }
      );
    }

    const { credentialId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = RevokeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const revoked = await revokeCentreCredential(
      credentialId,
      parsed.data.reason,
      actor.id,
      requestId
    );
    return NextResponse.json({ credential: revoked, requestId });
  } catch (error) {
    if (error instanceof AuthError || error instanceof CredentialError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to revoke credential", requestId } },
      { status: 500 }
    );
  }
}
