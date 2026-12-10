import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import { recordCentreReleaseReceipt } from "@/services/release/release-orchestrator";

const ReceiptSchema = z.object({
  packageId: z.string().min(1),
  channel: z.enum(["ONLINE_API", "OFFLINE_SMS_COMPACT"]),
  verifiedOffline: z.boolean(),
  printedCopies: z.number().int().min(0).max(5000).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "CENTRE_OPERATOR" || !actor.centreId) {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "CENTRE_OPERATOR required", requestId } },
        { status: 403 }
      );
    }

    const { examId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = ReceiptSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const receipt = await recordCentreReleaseReceipt({
      examId,
      centreId: actor.centreId,
      packageId: parsed.data.packageId,
      channel: parsed.data.channel,
      verifiedOffline: parsed.data.verifiedOffline,
      printedCopies: parsed.data.printedCopies,
      actorId: actor.id,
      requestId,
    });

    return NextResponse.json({ receipt, requestId });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to record release receipt", requestId } },
      { status: 500 }
    );
  }
}
