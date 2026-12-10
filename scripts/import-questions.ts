import "dotenv/config";
import path from "node:path";
import { prisma } from "@/lib/db/prisma";
import type { SourceAdapterId } from "@/services/ingestion/adapters/types";
import {
  resolveDefaultSourcePath,
  runIngestionPipeline,
} from "@/services/ingestion/pipeline";

function parseArgs(argv: string[]) {
  const args = new Map<string, string | boolean>();
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith("--")) {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        args.set(key, true);
      } else {
        args.set(key, next);
        i++;
      }
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const mode: "dry-run" | "validate-only" | "import" = args.has("validate-only")
    ? "validate-only"
    : args.has("dry-run")
      ? "dry-run"
      : "import";

  const sourcePath = args.has("source")
    ? path.resolve(String(args.get("source")))
    : resolveDefaultSourcePath();

  const adapter = (args.has("adapter") ? String(args.get("adapter")) : "auto") as
    | SourceAdapterId
    | "auto";
  const limit = args.has("limit") ? Number(args.get("limit")) : undefined;
  const seed = args.has("seed") ? String(args.get("seed")) : "ghost-paper-demo-2026";
  const allowExternalImageFetch = args.get("allow-external-image-fetch") === true;
  const strict3000 = args.get("strict-3000") === true;

  console.log(`[GHOST PAPER] Ingestion CLI`);
  console.log(`  Mode:    ${mode}`);
  console.log(`  Adapter: ${adapter}`);
  console.log(`  Source:  ${sourcePath}`);
  console.log(`  Seed:    ${seed}`);
  console.log(`  External Images: ${allowExternalImageFetch ? "FETCH_AND_VERIFY" : "EXCLUDE_UNVERIFIED"}`);

  const report = await runIngestionPipeline({
    sourcePath,
    adapter,
    mode,
    seed,
    limit,
    allowExternalImageFetch,
    strict3000,
    onProgress: (done, total) => {
      if (done === total || done % 400 === 0) {
        console.log(`  Progress: ${done}/${total}`);
      }
    },
  });

  console.log("\n=== Ingestion Summary ===");
  console.log(`Total Scanned: ${report.totalScanned}`);
  console.log(`Accepted:      ${report.acceptedCount}`);
  console.log(`Duplicates:    ${report.duplicateCount}`);
  console.log(`Rejected:      ${report.rejectedCount}`);
  console.log(`Unsupported:   ${report.unsupportedCount}`);

  console.log("\n=== Rejection Reasons ===");
  for (const [reason, count] of Object.entries(report.rejectionReasonCounts)) {
    console.log(`  ${reason}: ${count}`);
  }

  console.log("\n=== Topic Shortage Report (Target: 300/topic = 3,000) ===");
  for (const t of report.shortageReport.perTopic) {
    console.log(
      `  ${t.topicCode} | ${t.topicName.padEnd(46)} | ${String(t.available).padStart(4)} / ${t.target} (shortage: ${t.shortage})`
    );
  }
  console.log(
    `  TOTAL: ${report.shortageReport.actualTotal} / ${report.shortageReport.targetTotal} (shortage: ${report.shortageReport.totalShortage})`
  );
}

main()
  .catch((err) => {
    console.error("[GHOST PAPER] Ingestion failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
