import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db/prisma";
import { simulateConnectivity } from "@/services/centres/connectivity";
import { runDueGenerationJobs } from "@/services/scheduler/generation-scheduler";
import {
  exportCentreScopedPreDistributionBundle,
  importCandidateRoster,
} from "@/services/candidates/roster-service";
import { deriveDevCentreKeypair } from "@/services/credentials/centre-credentials";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("demo:setup is restricted to development/demo environments");
  }

  const trustee = await prisma.user.findFirst({
    where: { role: "TRUSTEE", status: "ACTIVE" },
    select: { id: true, name: true },
  });
  if (!trustee) {
    throw new Error("No active TRUSTEE found. Run `npm run users:provision` first.");
  }

  const sim = await simulateConnectivity({
    seed: "ghost-paper-connectivity-2026",
  });

  const [onlineCentre, offlineCentre] = await Promise.all([
    prisma.centre.findFirst({ where: { status: "ACTIVE", connectivityStatus: "ONLINE" }, orderBy: { code: "asc" } }),
    prisma.centre.findFirst({ where: { status: "ACTIVE", connectivityStatus: "OFFLINE" }, orderBy: { code: "asc" } }),
  ]);
  if (!onlineCentre || !offlineCentre) {
    throw new Error("Expected both ONLINE and OFFLINE centres from simulation.");
  }

  const now = Date.now();
  const releaseTime = new Date(now + 20_000);
  const startTime = new Date(now + 25_000);
  const endTime = new Date(now + 35 * 60_000);
  const generationStartAt = new Date(now);
  const distributionDeadline = new Date(now + 15_000);

  const exam = await prisma.$transaction(async (tx) => {
    const created = await tx.exam.create({
      data: {
        name: `GHOST PAPER Live Demo (${new Date(now).toISOString().slice(11, 19)} UTC)`,
        description: "Development-only compressed-timing national demonstration.",
        deliveryMode: "DIGITAL",
        generationStartAt,
        distributionDeadline,
        releaseTime,
        startTime,
        endTime,
        durationMinutes: 35,
        fairnessThreshold: 0.5,
        requiredTrusteeApprovals: 3,
        createdBy: trustee.id,
        status: "SCHEDULED",
      },
    });
    const centres = await tx.centre.findMany({ where: { status: "ACTIVE" }, select: { id: true } });
    await tx.examCentre.createMany({
      data: centres.map((c) => ({ examId: created.id, centreId: c.id, assignmentStatus: "ASSIGNED" })),
      skipDuplicates: true,
    });
    await tx.generationJob.create({
      data: {
        examId: created.id,
        status: "PENDING",
        scheduledFor: generationStartAt,
        randomSeed: `demo-${created.id}`,
        createdBy: trustee.id,
      },
    });
    return created;
  });

  const prep = await runDueGenerationJobs({ examId: exam.id, actorId: trustee.id, actorRole: "TRUSTEE" });
  if (prep.results[0]?.status !== "COMPLETED") {
    throw new Error(`Automated preparation failed: ${prep.results[0]?.error ?? "unknown"}`);
  }

  const roster = await importCandidateRoster({
    examId: exam.id,
    rows: [
      { rollNumber: "DEMO-ON-01", fullName: "Aarav Sharma", centreCode: onlineCentre.code, seatNumber: 1 },
      { rollNumber: "DEMO-ON-02", fullName: "Diya Patel", centreCode: onlineCentre.code, seatNumber: 2 },
      { rollNumber: "DEMO-OFF-01", fullName: "Rohan Verma", centreCode: offlineCentre.code, seatNumber: 1 },
      { rollNumber: "DEMO-OFF-02", fullName: "Meera Nair", centreCode: offlineCentre.code, seatNumber: 2 },
    ],
    actorId: trustee.id,
  });

  const [onlineBundle, offlineBundle] = await Promise.all([
    exportCentreScopedPreDistributionBundle({ examId: exam.id, centreId: onlineCentre.id, actorId: trustee.id }),
    exportCentreScopedPreDistributionBundle({ examId: exam.id, centreId: offlineCentre.id, actorId: trustee.id }),
  ]);

  const outDir = path.join(process.cwd(), "data", "demo");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "online-centre-bundle.json"), JSON.stringify(onlineBundle, null, 2));
  fs.writeFileSync(path.join(outDir, "offline-centre-bundle.json"), JSON.stringify(offlineBundle, null, 2));
  if (process.env.PACKAGE_SIGNING_PUBLIC_KEY) {
    fs.writeFileSync(path.join(outDir, "package-signing-public.pem"), process.env.PACKAGE_SIGNING_PUBLIC_KEY);
  }
  fs.writeFileSync(
    path.join(outDir, "online-centre-private.pem"),
    deriveDevCentreKeypair(onlineCentre.code, onlineCentre.keyVersion).privateKeyPem
  );
  fs.writeFileSync(
    path.join(outDir, "offline-centre-private.pem"),
    deriveDevCentreKeypair(offlineCentre.code, offlineCentre.keyVersion).privateKeyPem
  );
  fs.writeFileSync(
    path.join(outDir, "demo-credentials.json"),
    JSON.stringify(
      {
        examId: exam.id,
        releaseTime: releaseTime.toISOString(),
        startTime: startTime.toISOString(),
        connectivitySimulation: sim,
        onlineCentre: onlineCentre.code,
        offlineCentre: offlineCentre.code,
        candidates: roster.issuedCredentials,
      },
      null,
      2
    )
  );

  console.log("Demo setup complete:", {
    examId: exam.id,
    onlineCentre: onlineCentre.code,
    offlineCentre: offlineCentre.code,
    bundlesDir: outDir,
    candidatesImported: roster.importedCount,
  });
}

void main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
