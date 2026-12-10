import crypto from "node:crypto";
import { auth, currentUser } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import {
  acceptInvitationSchema,
  apiError,
  handleApiError,
} from "@/lib/validation/api";
import { acceptPrivilegedInvitation } from "@/services/auth/invitations";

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
    const parsed = acceptInvitationSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid token", requestId);
    }

    const user = await acceptPrivilegedInvitation({
      rawToken: parsed.data.token,
      clerkId: userId,
      authenticatedEmail: primaryEmail,
      requestId,
    });

    return NextResponse.json({
      user,
      redirectTo: resolveRoleRedirectPath(user.role),
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
