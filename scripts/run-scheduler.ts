import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { runDueGenerationJobs } from "@/services/scheduler/generation-scheduler";

async function main() {
  const limitArg = process.argv.indexOf("--limit");
  const limit = limitArg >= 0 && process.argv[limitArg + 1] ? Number(process.argv[limitArg + 1]) : 5;

  console.log(`[GHOST PAPER] Running due generation jobs (limit=${limit})...`);
  const summary = await runDueGenerationJobs({ limit });
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((err) => {
    console.error("Scheduler run failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
