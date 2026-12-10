import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { freezeAndSignExamCommitment } from "@/services/commitments/assignment-commitment";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("exams:configure");
    const { id } = await context.params;

    const { exam, commitment } = await freezeAndSignExamCommitment({
      examId: id,
      actorId: actor.id,
      actorRole: actor.role,
      requestId,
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
    return handleApiError(err, requestId);
  }
}
