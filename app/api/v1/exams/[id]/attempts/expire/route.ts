import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { expireOverdueAttempts } from "@/services/attempts/attempt-engine";

export async function POST(req: Request) {
  const requestId = crypto.randomUUID();
  try {
    const cronSecret = process.env.CRON_SECRET?.trim();
    const authHeader = req.headers.get("authorization");
    const isCronAuthorized =
      Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;

    if (!isCronAuthorized) {
      await requireRole("TRUSTEE");
    }

    const result = await expireOverdueAttempts();
    return NextResponse.json({ ...result, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
