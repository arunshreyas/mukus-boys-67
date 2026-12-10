import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";

export interface AuditEventInput {
  requestId: string;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  outcome: "ALLOWED" | "DENIED" | "ERROR";
  reasonCode?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Appends a hash-chained audit record without logging secrets, tokens, or question plaintext.
 */
export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  try {
    const latest = await prisma.auditLog.findFirst({
      orderBy: { timestamp: "desc" },
      select: { entryHash: true },
    });
    const previousHash = latest?.entryHash ?? "GENESIS";
    const ts = new Date();
    const payload = [
      input.requestId,
      input.actorId ?? "ANON",
      input.actorRole ?? "NONE",
      input.action,
      input.resourceType,
      input.resourceId ?? "",
      input.outcome,
      input.reasonCode ?? "",
      ts.toISOString(),
      previousHash,
    ].join("|");

    const entryHash = crypto.createHash("sha256").update(payload, "utf8").digest("hex");

    await prisma.auditLog.create({
      data: {
        requestId: input.requestId,
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        outcome: input.outcome,
        reasonCode: input.reasonCode ?? null,
        metadata: input.metadata ? (input.metadata as object) : undefined,
        previousHash,
        entryHash,
        timestamp: ts,
      },
    });
  } catch (err) {
    console.error("[AuditLog] Failed to persist audit record:", err instanceof Error ? err.message : "unknown");
  }
}
