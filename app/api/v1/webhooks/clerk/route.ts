import crypto from "node:crypto";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { apiError } from "@/lib/validation/api";
import {
  processClerkWebhookEvent,
  type ClerkWebhookUserPayload,
} from "@/services/auth/clerk-webhook";

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const svixId = req.headers.get("svix-id") ?? requestId;

  try {
    const evt = await verifyWebhook(req);
    const result = await processClerkWebhookEvent({
      svixId,
      eventType: evt.type,
      data: evt.data as unknown as ClerkWebhookUserPayload,
      requestId,
    });
    return NextResponse.json({ received: true, ...result });
  } catch (err) {
    await recordAuditEvent({
      requestId,
      actorId: null,
      actorRole: "SYSTEM_WEBHOOK",
      action: "CLERK_WEBHOOK_VERIFICATION",
      resourceType: "Webhook",
      resourceId: svixId,
      outcome: "DENIED",
      reasonCode: "INVALID_WEBHOOK_SIGNATURE",
    });
    return apiError(
      400,
      "INVALID_WEBHOOK_SIGNATURE",
      err instanceof Error ? err.message : "Invalid webhook signature",
      requestId
    );
  }
}
