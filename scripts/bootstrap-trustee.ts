import "dotenv/config";
import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main() {
  const email = getArg("--email")?.trim().toLowerCase();
  const clerkId = getArg("--clerk-id")?.trim();
  const name = getArg("--name")?.trim();

  if (!email || !clerkId) {
    console.error(
      "Usage: npm run trustee:bootstrap -- --email <existing-trustee-email> --clerk-id <user_...> [--name <name>]"
    );
    process.exitCode = 1;
    return;
  }

  const target = await prisma.user.findUnique({ where: { email } });
  if (!target || target.role !== "TRUSTEE") {
    console.error(
      `Refusing bootstrap: ${email} is not one of the five provisioned TRUSTEE accounts.`
    );
    process.exitCode = 1;
    return;
  }

  const conflicting = await prisma.user.findUnique({ where: { clerkId } });
  if (conflicting && conflicting.id !== target.id) {
    console.error(`Clerk ID ${clerkId} is already linked to another user (${conflicting.email}).`);
    process.exitCode = 1;
    return;
  }

  const updated = await prisma.user.update({
    where: { id: target.id },
    data: {
      clerkId,
      ...(name ? { name } : {}),
      status: "ACTIVE",
      isSynthetic: false,
      identityLinked: true,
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

  await recordAuditEvent({
    requestId: crypto.randomUUID(),
    actorId: updated.id,
    actorRole: "INFRA_BOOTSTRAP",
    action: "BOOTSTRAP_TRUSTEE_IDENTITY",
    resourceType: "User",
    resourceId: updated.id,
    outcome: "ALLOWED",
    metadata: { email: updated.email },
  });

  console.log("Trustee identity linked via infrastructure bootstrap:", updated);
}

main()
  .catch((err) => {
    console.error("Failed to bootstrap trustee identity:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(process.exitCode ?? 0);
  });
