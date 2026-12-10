import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requirePermission } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { freezeAndSignExamCommitment } from "@/services/commitments/assignment-commitment";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id } = await context.params;
  try {
    const actor = await requirePermission("exams:configure");

    const { exam, commitment } = await freezeAndSignExamCommitment({
      examId: id,
      actorId: actor.id,
      actorRole: actor.role,
      requestId,
    });

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId: id,
    });

    return NextResponse.json({
      exam,
      commitment: {
        id: commitment.id,
        manifestVersion: commitment.manifestVersion,
        commitmentHash: commitment.commitmentHash,
        signature: commitment.signature,
        signingKeyId: commitment.signingKeyId,
        publicKeyFingerprint: commitment.publicKeyFingerprint,
        isDevKey: commitment.isDevKey,
        createdAt: commitment.createdAt,
      },
    });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
      examId: id,
    });
    return handleApiError(err, requestId);
  }
}
