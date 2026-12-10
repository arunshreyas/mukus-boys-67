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

export function computeAuditEntryHash(params: {
  requestId: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: string;
  reasonCode: string | null;
  timestampIso: string;
  previousHash: string;
}): string {
  const payload = [
    params.requestId,
    params.actorId ?? "ANON",
    params.actorRole ?? "NONE",
    params.action,
    params.resourceType,
    params.resourceId ?? "",
    params.outcome,
    params.reasonCode ?? "",
    params.timestampIso,
    params.previousHash,
  ].join("|");

  return crypto.createHash("sha256").update(payload, "utf8").digest("hex");
}

/**
 * Appends a hash-chained audit record inside a transaction protected by a
 * PostgreSQL advisory lock so concurrent writes cannot fork the hash chain.
 * Never logs secrets, tokens, or question plaintext.
 */
export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      // Serialise hash-chain appends across concurrent requests
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(74829104)`;

      const latest = await tx.auditLog.findFirst({
        orderBy: [{ timestamp: "desc" }, { id: "desc" }],
        select: { entryHash: true },
      });

      const previousHash = latest?.entryHash ?? "GENESIS";
      const ts = new Date();
      const entryHash = computeAuditEntryHash({
        requestId: input.requestId,
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        outcome: input.outcome,
        reasonCode: input.reasonCode ?? null,
        timestampIso: ts.toISOString(),
        previousHash,
      });

      await tx.auditLog.create({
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
    });
  } catch (err) {
    console.error("[AuditLog] Failed to persist audit record:", err instanceof Error ? err.message : "unknown");
  }
}
