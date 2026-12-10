import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db/prisma";
import { deriveDevCentreKeypair } from "@/services/credentials/centre-credentials";
import { getPackageSigningPublicKeyPem } from "@/services/crypto/paper-package";
import { deriveDevWorkstationSecret, verifyWorkstationSecret } from "@/services/workstations/workstation-service";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Demo setup requires a synthetic development environment");

  const codes = ["CTR-001", "CTR-002"];
  const centres = await prisma.centre.findMany({
    where: { code: { in: codes }, status: "ACTIVE" },
    include: {
      credentials: { where: { status: "ACTIVE" } },
      users: { where: { role: "CENTRE_OPERATOR", status: "ACTIVE" }, orderBy: { createdAt: "asc" }, take: 1 },
      workstations: { where: { seatNumber: 1, registrationStatus: "REGISTERED" }, take: 1 },
    },
    orderBy: { code: "asc" },
  });
  if (centres.length !== codes.length) throw new Error("Both demonstration centres must be provisioned");

  const outputDir = path.resolve("data/centre-runtime/demo");
  mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  const packageKey = path.join(outputDir, "package-signing-public.pem");
  writeFileSync(packageKey, getPackageSigningPublicKeyPem(), { mode: 0o600 });
  const credentials: Record<string, { operatorId: string; centreId: string }> = {};
  for (const centre of centres) {
    const operator = centre.users[0];
    const device = centre.workstations[0];
    const keypair = deriveDevCentreKeypair(centre.code, centre.keyVersion);
    if (!operator || !device || !centre.credentials.some((key) =>
      key.isDevKey && key.publicKeyFingerprint === keypair.fingerprint
    )) {
      throw new Error(`${centre.code} needs an active operator, seeded centre key and registered workstation`);
    }
    const deviceSecret = deriveDevWorkstationSecret(device.code, device.credentialVersion);
    if (!verifyWorkstationSecret(deviceSecret, device.credentialHash)) {
      throw new Error(`${device.code} has a rotated credential. Use its provisioned secret and dedicated runtime setup.`);
    }
    const centreKey = path.join(outputDir, `${centre.code}-private.pem`);
    const runtimeToken = randomBytes(32).toString("hex");
    credentials[createHash("sha256").update(runtimeToken).digest("hex")] = {
      operatorId: operator.id,
      centreId: centre.id,
    };

    writeFileSync(centreKey, keypair.privateKeyPem, { mode: 0o600 });
    writeFileSync(path.join(outputDir, `${centre.code}.env`), [
      `CENTRE_RUNTIME_CENTRE_CODE=${centre.code}`,
      `CENTRE_RUNTIME_AUTH_TOKEN=${runtimeToken}`,
      `CENTRE_RUNTIME_OPERATOR_TOKEN=${randomBytes(32).toString("hex")}`,
      `CENTRE_RUNTIME_PRIVATE_KEY_FILE=${JSON.stringify(centreKey)}`,
      `CENTRE_RUNTIME_PACKAGE_PUBLIC_KEY_FILE=${JSON.stringify(packageKey)}`,
      `DEMO_WORKSTATION_CODE=${device.code}`,
      `DEMO_WORKSTATION_SECRET=${deviceSecret}`,
      "",
    ].join("\n"), { mode: 0o600 });
  }

  writeFileSync(path.join(outputDir, "central.env"), [
    "EXAM_DEMO_SCHEDULE=1",
    `CENTRE_RUNTIME_CREDENTIALS_JSON='${JSON.stringify(credentials)}'`,
    "",
  ].join("\n"), { mode: 0o600 });
  console.log(`Wrote private demo configuration to ${outputDir}. Schedule the exam from the trustee overview.`);
}

void main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
