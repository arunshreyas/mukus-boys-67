import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import {
  getTrusteeReleaseSummary,
  TrusteeError,
} from "@/services/release/trustee-approval";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (
      actor.role !== "TRUSTEE" &&
      actor.role !== "ADMIN" &&
      actor.role !== "CENTRE_OPERATOR"
    ) {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Access denied", requestId } },
        { status: 403 }
      );
    }

    const { id: examId } = await context.params;
    const summary = await getTrusteeReleaseSummary(examId);
    return NextResponse.json({ ...summary, requestId });
  } catch (error) {
    if (error instanceof AuthError || error instanceof TrusteeError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to load release status", requestId } },
      { status: 500 }
    );
  }
}
