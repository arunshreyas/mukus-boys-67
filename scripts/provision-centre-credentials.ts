import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { provisionDevCentreCredentials } from "@/services/credentials/centre-credentials";

async function main() {
  const result = await provisionDevCentreCredentials("CLI_PROVISION_CENTRE_CREDENTIALS");
  console.log("Centre credential provisioning complete:", result);
  const activeCount = await prisma.centreCredential.count({
    where: { status: "ACTIVE" },
  });
  console.log("Total ACTIVE CentreCredential rows:", activeCount);
}

main()
  .catch((err) => {
    console.error("Failed to provision centre credentials:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
