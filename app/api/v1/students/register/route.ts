import crypto from "node:crypto";
import { auth, currentUser } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import {
  apiError,
  handleApiError,
  studentRegistrationSchema,
} from "@/lib/validation/api";
import { completeStudentRegistration } from "@/services/auth/student-registration";

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const { userId } = await auth();
    if (!userId) {
      return apiError(401, "UNAUTHENTICATED", "Clerk authentication required", requestId);
    }

    const clerkUser = await currentUser();
    const primaryEmail =
      clerkUser?.primaryEmailAddress?.emailAddress ??
      clerkUser?.emailAddresses?.[0]?.emailAddress ??
      null;

    const body = await req.json().catch(() => null);
    const parsed = studentRegistrationSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const res = await completeStudentRegistration({
      clerkId: userId,
      authenticatedEmail: primaryEmail,
      fullName: parsed.data.fullName,
      registrationCode: parsed.data.registrationCode,
      institution: parsed.data.institution,
      requestId,
    });

    return NextResponse.json({
      ...res,
      redirectTo: resolveRoleRedirectPath("STUDENT"),
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
