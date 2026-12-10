import "dotenv/config";
import { setTimeout as delay } from "node:timers/promises";
import { prisma } from "@/lib/db/prisma";
import { runDueGenerationJobs } from "@/services/scheduler/generation-scheduler";

async function main() {
  const limitArg = process.argv.indexOf("--limit");
  const limit = limitArg >= 0 && process.argv[limitArg + 1] ? Number(process.argv[limitArg + 1]) : 5;

  console.log(`[GHOST PAPER] Running due generation jobs (limit=${limit})...`);
  const watch = process.argv.includes("--watch");
  let stopping = false;
  process.once("SIGTERM", () => { stopping = true; });
  process.once("SIGINT", () => { stopping = true; });
  do {
    try {
      const summary = await runDueGenerationJobs({ limit });
      if (summary.processed > 0 || !watch) console.log(JSON.stringify(summary, null, 2));
    } catch (error) {
      if (!watch) throw error;
      console.error("Scheduler polling failed:", error instanceof Error ? error.message : "unknown error");
    }
    if (watch && !stopping) await delay(5_000);
  } while (watch && !stopping);
}

main()
  .catch((err) => {
    console.error("Scheduler run failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
