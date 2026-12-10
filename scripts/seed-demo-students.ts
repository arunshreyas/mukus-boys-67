import "dotenv/config";
import { prisma } from "@/lib/db/prisma";

async function main() {
  const TARGET_COUNT = 1000;
  const existingSynthetic = await prisma.user.count({
    where: { role: "STUDENT", isSynthetic: true },
  });

  if (existingSynthetic >= TARGET_COUNT) {
    console.log(`Already provisioned ${existingSynthetic} synthetic students.`);
    return;
  }

  const toCreate: Array<{
    id: string;
    email: string;
    name: string;
    regCode: string;
  }> = [];

  for (let i = existingSynthetic + 1; i <= TARGET_COUNT; i++) {
    const padded = String(i).padStart(4, "0");
    toCreate.push({
      id: `synth-student-${padded}`,
      email: `synth.student.${padded}@demo.ghostpaper.local`,
      name: `Synthetic Student ${padded}`,
      regCode: `DEMO-STU-${padded}`,
    });
  }

  // Batch insert synthetic users & profiles (identityLinked = false -> cannot auth via Clerk)
  const BATCH = 100;
  for (let i = 0; i < toCreate.length; i += BATCH) {
    const slice = toCreate.slice(i, i + BATCH);
    await prisma.user.createMany({
      data: slice.map((s) => ({
        id: s.id,
        clerkId: null,
        email: s.email,
        name: s.name,
        role: "STUDENT",
        status: "ACTIVE",
        isSynthetic: true,
        identityLinked: false,
      })),
      skipDuplicates: true,
    });

    await prisma.studentProfile.createMany({
      data: slice.map((s) => ({
        userId: s.id,
        fullName: s.name,
        registrationCode: s.regCode,
        institution: "SYNTHETIC_DEMO_INSTITUTION",
        academicGrade: "Grade 12",
        profileCompleted: true,
        verifiedAt: new Date(),
      })),
      skipDuplicates: true,
    });
  }

  const finalCount = await prisma.user.count({
    where: { role: "STUDENT", isSynthetic: true },
  });
  console.log(`Synthetic demo student seeding complete. Total: ${finalCount}`);
}

main()
  .catch((err) => {
    console.error("Failed to seed demo students:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
