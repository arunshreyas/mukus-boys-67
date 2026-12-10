import "dotenv/config";
import assert from "node:assert/strict";
import { prisma } from "@/lib/db/prisma";
import {
  EXPECTED_TOTAL_WORKSTATIONS,
  provisionAllCentreWorkstations,
} from "@/services/workstations/workstation-service";

async function main() {
  console.log("=== GHOST PAPER Provisioning 25,000 Centre Workstations (500 x 50) ===");
  const result = await provisionAllCentreWorkstations();
  console.log("Provisioned summary:", result);
  assert.equal(result.centresCount, 500, "Expected 500 active centres");
  assert.equal(
    result.totalWorkstations,
    EXPECTED_TOTAL_WORKSTATIONS,
    `Expected ${EXPECTED_TOTAL_WORKSTATIONS} registered workstations`
  );
}

main()
  .catch((err) => {
    console.error("Workstation provisioning failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
