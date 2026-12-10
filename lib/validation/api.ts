import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError } from "@/lib/auth/auth-service";
import { LifecycleError } from "@/services/exams/lifecycle";

export const questionQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  topicCode: z.string().trim().max(32).optional(),
  chapter: z.string().trim().max(120).optional(),
  format: z.enum(["TEXT", "HTML", "MATHML", "IMAGE"]).optional(),
  search: z.string().trim().max(120).optional(),
});

export const userListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  role: z
    .enum(["ADMIN", "SETTER", "TRUSTEE", "CENTRE_OPERATOR", "INVESTIGATOR", "STUDENT"])
    .optional(),
  status: z.enum(["PENDING", "ACTIVE", "SUSPENDED", "DISABLED"]).optional(),
  search: z.string().trim().max(120).optional(),
});

export const createUserSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(120),
  role: z.enum([
    "SETTER",
    "CENTRE_OPERATOR",
    "INVESTIGATOR",
    "STUDENT",
  ]),
  centreId: z.string().trim().min(1).optional(),
  clerkId: z.string().trim().min(1).max(128).optional(),
  status: z.enum(["PENDING", "ACTIVE", "SUSPENDED", "DISABLED"]).default("ACTIVE"),
  isSynthetic: z.boolean().default(false),
});

export const updateUserStatusSchema = z.object({
  status: z.enum(["PENDING", "ACTIVE", "SUSPENDED", "DISABLED"]),
});

export const linkIdentitySchema = z.object({
  clerkId: z.string().trim().min(1).max(128),
});

export const createExamSchema = z.object({
  name: z.string().trim().min(3).max(160),
  description: z.string().trim().max(1000).optional(),
  instructions: z.string().trim().max(2000).optional(),
  deliveryMode: z.literal("DIGITAL").default("DIGITAL"),
  registrationOpenAt: z.coerce.date().optional(),
  registrationCloseAt: z.coerce.date().optional(),
  generationStartAt: z.coerce.date().optional(),
  distributionDeadline: z.coerce.date().optional(),
  reportingTime: z.coerce.date().optional(),
  releaseTime: z.coerce.date(),
  startTime: z.coerce.date(),
  endTime: z.coerce.date().optional(),
  durationMinutes: z.number().int().min(15).max(600).default(180),
  fairnessThreshold: z.number().min(0.01).max(2.0).default(0.5),
  requiredTrusteeApprovals: z.number().int().min(1).max(5).default(3),
});

export const scheduleExamSchema = z.object({
  scheduledFor: z.coerce.date().optional(),
  seed: z.string().trim().min(1).max(128).optional(),
});

export const updateExamSchema = z.object({
  name: z.string().trim().min(3).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  releaseTime: z.coerce.date().optional(),
  startTime: z.coerce.date().optional(),
  endTime: z.coerce.date().optional(),
  status: z.enum(["CANCELLED"]).optional(),
});

export const generateExamSchema = z.object({
  seed: z.string().trim().min(1).max(128).optional(),
});

export const issueInvitationSchema = z.object({
  invitedEmail: z.string().trim().email().max(254),
  ttlHours: z.number().int().min(1).max(168).default(72),
});

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export const studentRegistrationSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  registrationCode: z.string().trim().min(3).max(64),
  institution: z.string().trim().max(160).optional(),
});

export function apiError(
  status: number,
  code: string,
  message: string,
  requestId: string = crypto.randomUUID()
) {
  return NextResponse.json({ error: { code, message, requestId } }, { status });
}

export function handleApiError(err: unknown, requestId: string) {
  if (err instanceof AuthError || err instanceof LifecycleError) {
    return apiError(err.status, err.code, err.message, requestId);
  }
  if (
    err instanceof Error &&
    "status" in err &&
    "code" in err &&
    typeof (err as { status: unknown }).status === "number" &&
    typeof (err as { code: unknown }).code === "string"
  ) {
    const domainErr = err as Error & { status: number; code: string };
    if (domainErr.status >= 400 && domainErr.status < 500) {
      return apiError(domainErr.status, domainErr.code, domainErr.message, requestId);
    }
  }
  console.error(`[API:${requestId}] Unexpected error:`, err instanceof Error ? err.message : "unknown");
  return apiError(500, "INTERNAL_ERROR", "Internal server error", requestId);
}
