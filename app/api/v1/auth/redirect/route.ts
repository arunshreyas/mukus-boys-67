import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/auth-service";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import { handleApiError } from "@/lib/validation/api";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAuth();
    return NextResponse.json({
      role: actor.role,
      redirectTo: resolveRoleRedirectPath(actor.role),
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
