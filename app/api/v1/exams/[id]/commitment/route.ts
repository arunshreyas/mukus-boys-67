import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    await requireAnyRole(["ADMIN", "TRUSTEE", "INVESTIGATOR"]);
    const { id } = await context.params;

    const commitment = await prisma.assignmentCommitment.findUnique({
      where: { examId: id },
      select: {
        id: true,
        examId: true,
        generationRunId: true,
        manifestVersion: true,
        commitmentHash: true,
        signature: true,
        signingKeyId: true,
        publicKeyFingerprint: true,
        publicKeyPem: true,
        isDevKey: true,
        createdAt: true,
      },
    });

    if (!commitment) {
      return apiError(404, "COMMITMENT_NOT_FOUND", "No signed commitment for this examination", requestId);
    }

    return NextResponse.json(commitment);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
