import { recordAuditEvent } from "@/lib/audit/audit-log";
import { prisma } from "@/lib/db/prisma";

export interface ClerkWebhookUserPayload {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  email_addresses?: Array<{ id?: string; email_address: string }>;
  primary_email_address_id?: string | null;
}

export interface ClerkWebhookResult {
  handled: boolean;
  duplicate: boolean;
  action: string;
}

function extractPrimaryEmail(data: ClerkWebhookUserPayload): string | null {
  if (!data.email_addresses || data.email_addresses.length === 0) return null;
  if (data.primary_email_address_id) {
    const primary = data.email_addresses.find((e) => e.id === data.primary_email_address_id);
    if (primary?.email_address) return primary.email_address.toLowerCase();
  }
  return data.email_addresses[0]?.email_address?.toLowerCase() ?? null;
}

function extractDisplayName(data: ClerkWebhookUserPayload): string {
  const full = [data.first_name, data.last_name].filter(Boolean).join(" ").trim();
  return full || "Clerk User";
}

/**
 * Processes a verified Clerk webhook event idempotently.
 * Never derives privileged roles or account activation from Clerk metadata.
 */
export async function processClerkWebhookEvent(params: {
  svixId: string;
  eventType: string;
  data: ClerkWebhookUserPayload;
  requestId: string;
}): Promise<ClerkWebhookResult> {
  const { svixId, eventType, data, requestId } = params;

  // Idempotency guard via ProcessedWebhookEvent unique svixId
  const existing = await prisma.processedWebhookEvent.findUnique({
    where: { svixId },
  });
  if (existing) {
    return { handled: true, duplicate: true, action: "SKIPPED_DUPLICATE" };
  }

  let action = "IGNORED_EVENT";

  if (eventType === "user.created") {
    const email = extractPrimaryEmail(data);
    const name = extractDisplayName(data);

    const existingUser = await prisma.user.findUnique({
      where: { clerkId: data.id },
    });

    if (existingUser) {
      // Sync only permitted profile fields; never elevate role or status
      await prisma.user.update({
        where: { id: existingUser.id },
        data: { name, ...(email ? { email } : {}) },
      });
      action = "SYNCED_EXISTING_USER";
    } else if (
      email &&
      (await prisma.user.findUnique({ where: { email } }))?.role !== undefined
    ) {
      // A normal public signup must NEVER claim or activate an existing provisioned/privileged identity
      action = "BLOCKED_PRIVILEGED_EMAIL_COLLISION";
    } else {
      // Newly registered public Clerk users default to ACTIVE STUDENT (never privileged)
      try {
        await prisma.user.create({
          data: {
            clerkId: data.id,
            email,
            name,
            role: "STUDENT",
            status: "ACTIVE",
            isSynthetic: false,
            identityLinked: true,
          },
        });
        action = "CREATED_DEFAULT_STUDENT";
      } catch (err) {
        if (err && typeof err === "object" && "code" in err && err.code === "P2002") {
          const raced = await prisma.user.findUnique({ where: { clerkId: data.id } });
          if (raced) {
            action = "SYNCED_EXISTING_USER";
          } else {
            action = "BLOCKED_PRIVILEGED_EMAIL_COLLISION";
          }
        } else {
          throw err;
        }
      }
    }
  } else if (eventType === "user.updated") {
    const email = extractPrimaryEmail(data);
    const name = extractDisplayName(data);

    const existingUser = await prisma.user.findUnique({
      where: { clerkId: data.id },
    });
    if (existingUser) {
      await prisma.user.update({
        where: { id: existingUser.id },
        data: { name, ...(email ? { email } : {}) },
      });
      action = "UPDATED_PROFILE";
    }
  } else if (eventType === "user.deleted") {
    const existingUser = await prisma.user.findUnique({
      where: { clerkId: data.id },
    });
    if (existingUser) {
      await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          status: "DISABLED",
          clerkId: null,
          identityLinked: false,
        },
      });
      action = "DISABLED_DELETED_USER";
    }
  }

  await prisma.processedWebhookEvent.create({
    data: { svixId, eventType },
  });

  await recordAuditEvent({
    requestId,
    actorId: null,
    actorRole: "SYSTEM_WEBHOOK",
    action: `CLERK_WEBHOOK_${eventType.toUpperCase()}`,
    resourceType: "User",
    resourceId: data.id,
    outcome: "ALLOWED",
    reasonCode: action,
  });

  return { handled: true, duplicate: false, action };
}
