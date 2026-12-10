import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { completeStudentRegistration } from "@/services/auth/student-registration";
import {
  cancelStudentEnrollment,
  enrollStudentInExam,
} from "@/services/students/enrollment";
import { getCentrePhysicalStudentCounts } from "@/services/students/physical-counts";
import {
  getStudentAdmissionCard,
  recordCentreAttendance,
} from "@/services/students/admission";
import { getDigitalWaitingRoomStatus } from "@/services/attempts/waiting-room";
import {
  importPhysicalResultCsvBatch,
  submitIndividualPhysicalResult,
} from "@/services/evaluation/physical-results";
import { publishExamResults } from "@/services/evaluation/publication";
import {
  getStudentAnalyticsOverview,
  getStudentTopicAnalytics,
  listPublishedStudentResults,
} from "@/services/students/analytics";

async function main() {
  console.log("=== GHOST PAPER Phase 4 E2E Integration ===");
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();

  // 1. Register 2 isolated test students (1 digital, 1 physical)
  const digRes = await completeStudentRegistration({
    clerkId: `e2e_clerk_dig_${suffix}`,
    authenticatedEmail: `e2e.dig.${suffix.toLowerCase()}@test.ghostpaper.local`,
    fullName: `E2E Digital Student ${suffix}`,
    registrationCode: `E2E-DIG-${suffix}`,
    institution: "E2E Test Academy",
    academicGrade: "Grade 12",
  });
  const phyRes = await completeStudentRegistration({
    clerkId: `e2e_clerk_phy_${suffix}`,
    authenticatedEmail: `e2e.phy.${suffix.toLowerCase()}@test.ghostpaper.local`,
    fullName: `E2E Physical Student ${suffix}`,
    registrationCode: `E2E-PHY-${suffix}`,
    institution: "E2E Test Academy",
    academicGrade: "Grade 12",
  });
  console.log("1. Registered test students:", {
    digitalStudentId: digRes.user.id,
    physicalStudentId: phyRes.user.id,
  });

  // 2. Create an isolated Phase 4 demonstration exam for registration/physical/publication checks
  const trustee = await prisma.user.findFirstOrThrow({
    where: { role: "TRUSTEE", status: "ACTIVE" },
  });
  const now = new Date();
  const exam = await prisma.exam.create({
    data: {
      name: `Phase 4 E2E Exam (${suffix})`,
      description: "Isolated Phase 4 integration test examination",
      deliveryMode: "DIGITAL",
      registrationOpenAt: new Date(now.getTime() - 3600_000),
      registrationCloseAt: new Date(now.getTime() + 3600_000),
      releaseTime: new Date(now.getTime() + 7200_000),
      startTime: new Date(now.getTime() + 9000_000),
      endTime: new Date(now.getTime() + 19800_000),
      durationMinutes: 180,
      status: "SCHEDULED",
      createdBy: trustee.id,
    },
  });

  const centre = await prisma.centre.findFirstOrThrow({
    where: { status: "ACTIVE" },
    orderBy: { code: "asc" },
  });
  const centreOperator = await prisma.user.findFirstOrThrow({
    where: { centreId: centre.id, role: "CENTRE_OPERATOR" },
  });

  // 3. Enroll both students and verify duplicate enrollment is rejected
  const digEnroll = await enrollStudentInExam({
    studentUserId: digRes.user.id,
    examId: exam.id,
    preferredCentreId: centre.id,
    deliveryMode: "DIGITAL",
  });
  const phyEnroll = await enrollStudentInExam({
    studentUserId: phyRes.user.id,
    examId: exam.id,
    preferredCentreId: centre.id,
    deliveryMode: "PHYSICAL",
  });

  let duplicateRejected = false;
  try {
    await enrollStudentInExam({
      studentUserId: digRes.user.id,
      examId: exam.id,
      preferredCentreId: centre.id,
    });
  } catch {
    duplicateRejected = true;
  }
  assert.equal(duplicateRejected, true, "Duplicate enrollment must fail");
  console.log("2. Enrolled students & verified duplicate rejection:", {
    examId: exam.id,
    centreCode: centre.code,
    duplicateRejected,
  });

  // 4. Verify physical student counts reflect real DB enrollment
  const counts = await getCentrePhysicalStudentCounts(exam.id, centre.id);
  assert.equal(counts.expectedAttendance, 1);
  assert.equal(counts.requiredCopies, 1);
  console.log("3. Physical counts verified:", counts);

  // 5. Verify admit card contains no questions
  const admit = await getStudentAdmissionCard(digRes.user.id, exam.id);
  assert.equal("questions" in admit, false);
  assert.ok(admit.admissionRef?.startsWith("ADM-"));

  // 6. Verify premature digital waiting room fails closed (canStart = false)
  const wr = await getDigitalWaitingRoomStatus({
    studentUserId: digRes.user.id,
    examId: exam.id,
  });
  assert.equal(wr.canStart, false);
  assert.ok(wr.blockingReason !== null);
  console.log("4. Premature waiting room fail-closed:", {
    canStart: wr.canStart,
    blockingReason: wr.blockingReason,
  });

  // 7. Physical attendance + physical result submission + cross-centre rejection + CSV dryRun
  await recordCentreAttendance({
    examId: exam.id,
    centreId: centre.id,
    actorId: centreOperator.id,
    entries: [{ enrollmentId: phyEnroll.id, attendanceStatus: "PRESENT" }],
  });

  const otherCentre = await prisma.centre.findFirstOrThrow({
    where: { id: { not: centre.id }, status: "ACTIVE" },
  });
  let crossCentreBlocked = false;
  try {
    await submitIndividualPhysicalResult({
      examId: exam.id,
      centreId: otherCentre.id,
      operatorId: centreOperator.id,
      registrationCode: `E2E-PHY-${suffix}`,
      score: 76,
      maxScore: 90,
    });
  } catch {
    crossCentreBlocked = true;
  }
  assert.equal(crossCentreBlocked, true, "Cross-centre physical result must fail");

  const dryCsv = await importPhysicalResultCsvBatch({
    examId: exam.id,
    centreId: centre.id,
    operatorId: centreOperator.id,
    dryRun: true,
    csvText: `registrationCode,examId,centreCode,score,maxScore,attendanceStatus\nE2E-PHY-${suffix},${exam.id},${centre.code},76,90,PRESENT`,
  });
  assert.equal(dryCsv.validCount, 1);
  assert.equal(dryCsv.errorCount, 0);

  await submitIndividualPhysicalResult({
    examId: exam.id,
    centreId: centre.id,
    operatorId: centreOperator.id,
    registrationCode: `E2E-PHY-${suffix}`,
    score: 76,
    maxScore: 90,
    attendanceStatus: "PRESENT",
  });

  // 8. Verify unpublished result is hidden, then publish & verify history + analytics
  const beforePub = await listPublishedStudentResults(phyRes.user.id);
  assert.equal(beforePub.length, 0, "Unpublished results must not be visible");

  const pub = await publishExamResults({
    examId: exam.id,
    actorId: trustee.id,
  });
  assert.equal(pub.publishedCount, 1);

  const afterPub = await listPublishedStudentResults(phyRes.user.id);
  assert.equal(afterPub.length, 1);
  assert.equal(afterPub[0].score, 76);

  const overview = await getStudentAnalyticsOverview(phyRes.user.id);
  const topics = await getStudentTopicAnalytics(phyRes.user.id);
  assert.equal(overview.completedExaminations, 1);
  assert.equal(topics.available, false, "Total-only physical result must not fabricate topic analytics");

  // 9. Clean up cancellation test on digital enrollment
  const cancelled = await cancelStudentEnrollment({
    studentUserId: digRes.user.id,
    enrollmentId: digEnroll.id,
  });
  assert.equal(cancelled.enrollmentStatus, "CANCELLED");

  console.log("5. Phase 4 E2E passed:", {
    examId: exam.id,
    publishedScore: afterPub[0].score,
    overview,
    topicAnalyticsAvailable: topics.available,
  });
}

main()
  .catch((err) => {
    console.error("Phase 4 E2E failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
