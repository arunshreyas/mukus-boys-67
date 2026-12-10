import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import {
  captureReleaseConnectivitySnapshot,
  simulateConnectivity,
} from "@/services/centres/connectivity";

async function main() {
  const args = process.argv.slice(2);
  const seedIdx = args.indexOf("--seed");
  const seed = seedIdx >= 0 && args[seedIdx + 1] ? args[seedIdx + 1] : "ghost-paper-connectivity-2026";

  const offlineIdx = args.indexOf("--offline");
  const offlineCount = offlineIdx >= 0 && args[offlineIdx + 1] ? Number(args[offlineIdx + 1]) : 100;

  const res = await simulateConnectivity({ seed, offlineCount });
  console.log("=== GHOST PAPER Centre Connectivity Simulation ===");
  console.log(`Seed:    ${res.seed}`);
  console.log(`Total:   ${res.total}`);
  console.log(`Online:  ${res.online}`);
  console.log(`Offline: ${res.offline}`);

  // Also capture snapshot for the demonstration exam if present
  const demoExam = await prisma.exam.findFirst({
    where: { name: "GHOST PAPER 2026 Full-Scale Demonstration Exam" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (demoExam) {
    const snap = await captureReleaseConnectivitySnapshot(demoExam.id, seed);
    console.log(
      `Captured ExamConnectivitySnapshot for ${demoExam.id}: total=${snap.total} online=${snap.online} offline=${snap.offline} unknown=${snap.unknown}`
    );
  }
}

main()
  .catch((err) => {
    console.error("Simulation failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
