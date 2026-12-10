import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { verifyExamCommitment } from "@/services/commitments/assignment-commitment";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole(["ADMIN", "TRUSTEE", "INVESTIGATOR"]);
    const { id } = await context.params;

    const result = await verifyExamCommitment(id);

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "EXAM_VERIFY_COMMITMENT",
      resourceType: "AssignmentCommitment",
      resourceId: id,
      outcome: result.verified ? "ALLOWED" : "DENIED",
      reasonCode: result.verified ? "VERIFIED" : result.failures[0] ?? "VERIFICATION_FAILED",
    });

    return NextResponse.json(result, { status: result.verified ? 200 : 422 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
