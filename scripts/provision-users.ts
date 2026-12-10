import "dotenv/config";
import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";

const TOTAL_CENTRES = 500;
const TRUSTEE_NAMES = [
  "Kalpana Singh",
  "Mukesh Singh",
  "Saurabh Singh",
  "Avinash Soni",
  "Raj Mohan Mishra",
] as const;

function buildDemoPublicKey(centreCode: string): string {
  // Deterministic demo public key fingerprint (private key kept outside central DB)
  const digest = crypto
    .createHash("sha256")
    .update(`ghost-paper:centre-pubkey:v1:${centreCode}`)
    .digest("base64");
  return `ed25519-demo:${digest}`;
}

async function main() {
  console.log("=== GHOST PAPER Idempotent User & Centre Provisioning ===");

  // 1. Preserve existing 40 synthetic setters
  const existingSetters = await prisma.user.count({ where: { role: "SETTER" } });
  console.log(`Existing SETTER accounts preserved: ${existingSetters}`);
  if (existingSetters !== 40) {
    throw new Error(`Expected 40 existing setters, found ${existingSetters}`);
  }

  // 2. Provision 1 Administrator
  const adminClerkId = process.env.BOOTSTRAP_ADMIN_CLERK_ID?.trim() || null;
  await prisma.user.upsert({
    where: { email: "admin@ghostpaper.local" },
    update: {
      role: "ADMIN",
      status: "ACTIVE",
      ...(adminClerkId ? { clerkId: adminClerkId, identityLinked: true } : {}),
    },
    create: {
      clerkId: adminClerkId,
      email: "admin@ghostpaper.local",
      name: "System Administrator",
      role: "ADMIN",
      status: "ACTIVE",
      isSynthetic: false,
      identityLinked: Boolean(adminClerkId),
    },
  });

  const existingTrustees = await prisma.user.count({ where: { role: "TRUSTEE" } });
  if (existingTrustees < TRUSTEE_NAMES.length) {
    for (let i = 0; i < TRUSTEE_NAMES.length; i++) {
      const pad = String(i + 1).padStart(2, "0");
      const name = TRUSTEE_NAMES[i];
      await prisma.user.upsert({
        where: { email: `trustee.${pad}@ghostpaper.local` },
        update: { name, role: "TRUSTEE", status: "ACTIVE" },
        create: {
          clerkId: null,
          email: `trustee.${pad}@ghostpaper.local`,
          name,
          role: "TRUSTEE",
          status: "ACTIVE",
          isSynthetic: true,
          identityLinked: false,
        },
      });
    }
  }

  // 4. Provision 1 Investigator
  await prisma.user.upsert({
    where: { email: "investigator.01@ghostpaper.local" },
    update: { role: "INVESTIGATOR", status: "ACTIVE" },
    create: {
      clerkId: null,
      email: "investigator.01@ghostpaper.local",
      name: "Lead Leak Investigator",
      role: "INVESTIGATOR",
      status: "ACTIVE",
      isSynthetic: true,
      identityLinked: false,
    },
  });

  // 5. Provision 500 Centres (batched)
  const centreInputs = Array.from({ length: TOTAL_CENTRES }, (_, idx) => {
    const num = String(idx + 1).padStart(3, "0");
    const code = `CTR-${num}`;
    return {
      code,
      name: `Examination Centre ${num}`,
      registeredLocation: `Zone-${(idx % 10) + 1} / District-${(idx % 50) + 1}`,
      publicKey: buildDemoPublicKey(code),
      keyVersion: 1,
      status: "ACTIVE",
    };
  });

  for (let i = 0; i < centreInputs.length; i += 100) {
    await prisma.centre.createMany({
      data: centreInputs.slice(i, i + 100),
      skipDuplicates: true,
    });
  }

  const allCentres = await prisma.centre.findMany({
    orderBy: { code: "asc" },
    select: { id: true, code: true },
  });

  // 6. Provision 500 Centre Operators (1 per Centre, batched)
  const operatorInputs = allCentres.map((c) => ({
    clerkId: null,
    email: `operator.${c.code.toLowerCase()}@ghostpaper.local`,
    name: `Operator ${c.code}`,
    role: "CENTRE_OPERATOR" as const,
    status: "ACTIVE" as const,
    centreId: c.id,
    isSynthetic: true,
    identityLinked: false,
  }));

  for (let i = 0; i < operatorInputs.length; i += 100) {
    await prisma.user.createMany({
      data: operatorInputs.slice(i, i + 100),
      skipDuplicates: true,
    });
  }

  // Report exact counts
  const roleCounts = await prisma.user.groupBy({
    by: ["role"],
    _count: { role: true },
  });
  const totalCentres = await prisma.centre.count();
  console.log(`Total Centres: ${totalCentres}`);
  console.log("User Role Counts:");
  for (const rc of roleCounts) {
    console.log(`  ${rc.role}: ${rc._count.role}`);
  }
}

main()
  .catch((err) => {
    console.error("Provisioning failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
