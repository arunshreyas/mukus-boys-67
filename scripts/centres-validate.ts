import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { getConnectivityStats } from "@/services/centres/connectivity";

async function main() {
  const stats = await getConnectivityStats();
  const duplicateCodes = await prisma.centre.groupBy({
    by: ["code"],
    _count: { code: true },
    having: { code: { _count: { gt: 1 } } },
  });

  const centresWithoutOperator = await prisma.centre.count({
    where: { users: { none: { role: "CENTRE_OPERATOR" } } },
  });

  const checks = [
    { name: "Total centres === 500", ok: stats.total === 500, detail: `actual=${stats.total}` },
    { name: "Online simulated centres === 400", ok: stats.online === 400, detail: `actual=${stats.online}` },
    { name: "Offline simulated centres === 100", ok: stats.offline === 100, detail: `actual=${stats.offline}` },
    { name: "Unknown simulated centres === 0", ok: stats.unknown === 0, detail: `actual=${stats.unknown}` },
    { name: "Duplicate centres === 0", ok: duplicateCodes.length === 0, detail: `actual=${duplicateCodes.length}` },
    { name: "Missing operator assignments === 0", ok: centresWithoutOperator === 0, detail: `actual=${centresWithoutOperator}` },
  ];

  console.log("=== GHOST PAPER Centre Connectivity Validation ===");
  for (const c of checks) {
    console.log(`[${c.ok ? "PASS" : "FAIL"}] ${c.name} -> ${c.detail}`);
  }

  if (checks.some((c) => !c.ok)) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("Validation failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
