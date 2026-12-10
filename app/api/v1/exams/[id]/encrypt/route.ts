import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import { LifecycleError } from "@/services/exams/lifecycle";
import {
  encryptExamPapers,
  PackageCryptoError,
} from "@/services/crypto/paper-package";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "ADMIN") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only ADMIN can initiate encryption", requestId } },
        { status: 403 }
      );
    }
    const { id: examId } = await context.params;
    const result = await encryptExamPapers({
      examId,
      actorId: actor.id,
      requestId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof LifecycleError ||
      error instanceof PackageCryptoError
    ) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Encryption failed", requestId } },
      { status: 500 }
    );
  }
}
