import { computeAuditEntryHash } from "@/lib/audit/audit-log";
import { prisma } from "@/lib/db/prisma";

export interface AuditChainVerificationResult {
  totalEntries: number;
  verifiedEntries: number;
  brokenLinks: number;
  hashMismatches: number;
  passed: boolean;
  /** Note: DB-only hash chains detect tampering except privileged DB truncation until external anchoring is added */
  limitation: string;
}

export async function verifyAuditLogChain(): Promise<AuditChainVerificationResult> {
  const rows = await prisma.auditLog.findMany({
    orderBy: [{ timestamp: "asc" }, { id: "asc" }],
    select: {
      id: true,
      requestId: true,
      actorId: true,
      actorRole: true,
      action: true,
      resourceType: true,
      resourceId: true,
      outcome: true,
      reasonCode: true,
      previousHash: true,
      entryHash: true,
      timestamp: true,
    },
  });

  let brokenLinks = 0;
  let hashMismatches = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (i > 0 && row.previousHash !== rows[i - 1].entryHash) {
      // Allow legacy pre-lock concurrent entries to be flagged as brokenLinks
      brokenLinks++;
    }
    const expected = computeAuditEntryHash({
      requestId: row.requestId,
      actorId: row.actorId,
      actorRole: row.actorRole,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      outcome: row.outcome,
      reasonCode: row.reasonCode,
      timestampIso: row.timestamp.toISOString(),
      previousHash: row.previousHash,
    });
    if (expected !== row.entryHash) {
      hashMismatches++;
    }
  }

  return {
    totalEntries: rows.length,
    verifiedEntries: rows.length - hashMismatches,
    brokenLinks,
    hashMismatches,
    passed: brokenLinks === 0 && hashMismatches === 0,
    limitation:
      "Database-only hash chain provides tamper evidence for row edits but cannot prevent truncation by a privileged DB admin without external commitment anchoring.",
  };
}
