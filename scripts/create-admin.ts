import "dotenv/config";
import { prisma } from "@/lib/db/prisma";

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main() {
  const email = getArg("--email")?.trim().toLowerCase();
  const name = getArg("--name")?.trim() ?? "Administrator";
  const clerkId = getArg("--clerk-id")?.trim() ?? null;

  if (!email) {
    console.error("Usage: npm run admin:create -- --email <email> [--name <name>] [--clerk-id <clerkId>]");
    process.exitCode = 1;
    return;
  }

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      name,
      role: "ADMIN",
      status: "ACTIVE",
      isSynthetic: false,
      ...(clerkId ? { clerkId, identityLinked: true } : {}),
    },
    create: {
      email,
      name,
      role: "ADMIN",
      status: "ACTIVE",
      isSynthetic: false,
      clerkId,
      identityLinked: Boolean(clerkId),
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      clerkId: true,
      identityLinked: true,
    },
  });

  console.log("Admin account ready:", user);
}

main()
  .catch((err) => {
    console.error("Failed to create admin:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
