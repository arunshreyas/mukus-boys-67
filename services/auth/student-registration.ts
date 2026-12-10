import crypto from "node:crypto";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { AuthError } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";

export async function completeStudentRegistration(params: {
  clerkId: string;
  authenticatedEmail: string | null;
  fullName: string;
  registrationCode: string;
  institution?: string;
  academicGrade?: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  if (!params.authenticatedEmail) {
    throw new AuthError(403, "EMAIL_VERIFICATION_REQUIRED", "Verified email is required for student registration");
  }

  const emailNorm = params.authenticatedEmail.trim().toLowerCase();
  const existingUser = await prisma.user.findUnique({
    where: { clerkId: params.clerkId },
  });

  if (existingUser) {
    if (existingUser.role !== "STUDENT") {
      throw new AuthError(
        403,
        "ROLE_MISMATCH",
        "Privileged accounts cannot use student public registration"
      );
    }
    if (existingUser.status === "SUSPENDED" || existingUser.status === "DISABLED") {
      throw new AuthError(403, `ACCOUNT_${existingUser.status}`, `Account is ${existingUser.status}`);
    }
  } else {
    // Reject if email collides with any existing privileged account
    const emailOwner = await prisma.user.findUnique({ where: { email: emailNorm } });
    if (emailOwner) {
      throw new AuthError(
        403,
        "EMAIL_RESERVED",
        "This email belongs to an existing provisioned account"
      );
    }
  }

  const regCodeNorm = params.registrationCode.trim().toUpperCase();
  const duplicateReg = await prisma.studentProfile.findUnique({
    where: { registrationCode: regCodeNorm },
  });
  if (duplicateReg && duplicateReg.userId !== existingUser?.id) {
    throw new AuthError(403, "DUPLICATE_REGISTRATION_CODE", "Registration code is already in use");
  }

  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const user = existingUser
      ? await tx.user.update({
          where: { id: existingUser.id },
          data: {
            name: params.fullName.trim(),
            email: emailNorm,
            status: "ACTIVE",
            identityLinked: true,
          },
        })
      : await tx.user.create({
          data: {
            clerkId: params.clerkId,
            email: emailNorm,
            name: params.fullName.trim(),
            role: "STUDENT",
            status: "ACTIVE",
            isSynthetic: false,
            identityLinked: true,
          },
        });

    const profile = await tx.studentProfile.upsert({
      where: { userId: user.id },
      update: {
        fullName: params.fullName.trim(),
        registrationCode: regCodeNorm,
        institution: params.institution?.trim() || null,
        academicGrade: params.academicGrade?.trim() || null,
        profileCompleted: true,
        verifiedAt: now,
      },
      create: {
        userId: user.id,
        fullName: params.fullName.trim(),
        registrationCode: regCodeNorm,
        institution: params.institution?.trim() || null,
        academicGrade: params.academicGrade?.trim() || null,
        profileCompleted: true,
        verifiedAt: now,
      },
    });

    return { user, profile };
  });

  await recordAuditEvent({
    requestId,
    actorId: result.user.id,
    actorRole: "STUDENT",
    action: "COMPLETE_STUDENT_REGISTRATION",
    resourceType: "StudentProfile",
    resourceId: result.profile.id,
    outcome: "ALLOWED",
  });

  return {
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      role: result.user.role,
      status: result.user.status,
    },
    profile: result.profile,
  };
}

export async function getStudentMeSummary(studentUserId: string) {
  const [profile, enrollments, publishedResults] = await Promise.all([
    prisma.studentProfile.findUnique({ where: { userId: studentUserId } }),
    prisma.examEnrollment.findMany({
      where: { studentId: studentUserId, status: "ENROLLED" },
      select: {
        id: true,
        examId: true,
        centreId: true,
        status: true,
        enrolledAt: true,
        exam: {
          select: { id: true, name: true, startTime: true, endTime: true, status: true },
        },
      },
    }),
    // Only expose published results; never expose unpublished results or answer keys
    prisma.examResult.findMany({
      where: {
        studentId: studentUserId,
        publicationStatus: "PUBLISHED",
        publishedAt: { not: null },
      },
      select: {
        id: true,
        examId: true,
        score: true,
        maxScore: true,
        percentage: true,
        evaluationSource: true,
        publishedAt: true,
      },
    }),
  ]);

  return { profile, enrollments, publishedResults };
}

export async function updateStudentProfile(params: {
  studentUserId: string;
  fullName?: string;
  institution?: string | null;
  academicGrade?: string | null;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const existing = await prisma.studentProfile.findUnique({
    where: { userId: params.studentUserId },
  });
  if (!existing) {
    throw new AuthError(403, "PROFILE_NOT_FOUND", "Student profile not found");
  }

  const nextFullName = params.fullName?.trim() || existing.fullName;
  const nextInstitution =
    params.institution === undefined
      ? existing.institution
      : params.institution?.trim() || null;
  const nextGrade =
    params.academicGrade === undefined
      ? existing.academicGrade
      : params.academicGrade?.trim() || null;
  const profileCompleted = Boolean(nextFullName && existing.registrationCode);

  const [updated] = await prisma.$transaction([
    prisma.studentProfile.update({
      where: { userId: params.studentUserId },
      data: {
        fullName: nextFullName,
        institution: nextInstitution,
        academicGrade: nextGrade,
        profileCompleted,
      },
    }),
    prisma.user.update({
      where: { id: params.studentUserId },
      data: { name: nextFullName },
    }),
  ]);

  await recordAuditEvent({
    requestId,
    actorId: params.studentUserId,
    actorRole: "STUDENT",
    action: "UPDATE_STUDENT_PROFILE",
    resourceType: "StudentProfile",
    resourceId: updated.id,
    outcome: "ALLOWED",
  });

  return updated;
}
