import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { getConnectivityStats } from "@/services/centres/connectivity";

async function main() {
  const stats = await getConnectivityStats();
  console.log("=== GHOST PAPER Centre Connectivity Stats ===");
  console.log(JSON.stringify(stats, null, 2));
}

main()
  .catch((err) => {
    console.error("Stats failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
