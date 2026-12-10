import "dotenv/config";
import { prisma } from "@/lib/db/prisma";

async function main() {
  const roleCounts = await prisma.user.groupBy({
    by: ["role"],
    _count: { role: true },
  });

  const countByRole = new Map(roleCounts.map((r) => [r.role, r._count.role]));

  const unlinkedPrivilegedSynthetic = await prisma.user.count({
    where: {
      isSynthetic: true,
      identityLinked: false,
      clerkId: { not: null },
    },
  });

  const operatorsWithoutCentre = await prisma.user.count({
    where: { role: "CENTRE_OPERATOR", centreId: null },
  });

  const activeAdmins = await prisma.user.count({
    where: { role: "ADMIN", status: "ACTIVE" },
  });

  const checks = [
    { name: "Active legacy ADMIN === 0", ok: activeAdmins === 0, detail: `actual=${activeAdmins}` },
    { name: "SETTER === 40", ok: countByRole.get("SETTER") === 40, detail: `actual=${countByRole.get("SETTER") ?? 0}` },
    { name: "TRUSTEE === 5", ok: countByRole.get("TRUSTEE") === 5, detail: `actual=${countByRole.get("TRUSTEE") ?? 0}` },
    { name: "CENTRE_OPERATOR === 500", ok: countByRole.get("CENTRE_OPERATOR") === 500, detail: `actual=${countByRole.get("CENTRE_OPERATOR") ?? 0}` },
    { name: "INVESTIGATOR === 1", ok: countByRole.get("INVESTIGATOR") === 1, detail: `actual=${countByRole.get("INVESTIGATOR") ?? 0}` },
    { name: "Unlinked synthetic with clerkId === 0", ok: unlinkedPrivilegedSynthetic === 0, detail: `actual=${unlinkedPrivilegedSynthetic}` },
    { name: "Operators without centre === 0", ok: operatorsWithoutCentre === 0, detail: `actual=${operatorsWithoutCentre}` },
  ];

  console.log("=== GHOST PAPER User Provisioning Validation ===");
  for (const c of checks) {
    console.log(`[${c.ok ? "PASS" : "FAIL"}] ${c.name} -> ${c.detail}`);
  }

  if (checks.some((c) => !c.ok)) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("users:validate error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
