import crypto from "node:crypto";
import type { ContentBlock, NormalizedOption } from "@/services/ingestion/types";

function canonicalizeBlock(block: ContentBlock): string {
  switch (block.type) {
    case "TEXT":
      return `T:${block.text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()}`;
    case "HTML":
      return `H:${block.html.normalize("NFKC").replace(/\s+/g, " ").trim()}`;
    case "MATHML":
      // Preserve exact mathematical symbols, numbers, superscripts, subscripts, and structure
      return `M:${block.mathml.normalize("NFKC").replace(/>\s+</g, "><").replace(/\s+/g, " ").trim()}`;
    case "IMAGE":
      return `I:${block.assetSha256 ?? block.src.trim()}`;
  }
}

/**
 * Computes a deterministic SHA-256 fingerprint over canonicalised question blocks
 * and options (preserving numbers, mathematical symbols, and negation).
 */
export function computeContentFingerprint(
  questionBlocks: ContentBlock[],
  options: NormalizedOption[]
): string {
  const qPart = questionBlocks.map(canonicalizeBlock).join("|");
  const optPart = options
    .map((o) => `${o.id}:${o.blocks.map(canonicalizeBlock).join("+")}:${o.isCorrect ? "1" : "0"}`)
    .join("||");
  return crypto
    .createHash("sha256")
    .update(`gp:qfp:v1:${qPart}###${optPart}`, "utf8")
    .digest("hex");
}

export class DeduplicationRegistry {
  private seenSourceIds = new Set<string>();
  private seenFingerprints = new Set<string>();

  constructor(existingSourceIds: string[] = [], existingFingerprints: string[] = []) {
    for (const id of existingSourceIds) this.seenSourceIds.add(id);
    for (const fp of existingFingerprints) this.seenFingerprints.add(fp);
  }

  checkAndRegister(sourceId: string | null, fingerprint: string): {
    isDuplicate: boolean;
    reason?: "DUPLICATE_SOURCE_ID" | "DUPLICATE_CONTENT_FINGERPRINT";
  } {
    if (sourceId && this.seenSourceIds.has(sourceId)) {
      return { isDuplicate: true, reason: "DUPLICATE_SOURCE_ID" };
    }
    if (this.seenFingerprints.has(fingerprint)) {
      return { isDuplicate: true, reason: "DUPLICATE_CONTENT_FINGERPRINT" };
    }
    if (sourceId) this.seenSourceIds.add(sourceId);
    this.seenFingerprints.add(fingerprint);
    return { isDuplicate: false };
  }
}
