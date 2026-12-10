import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { apiError, handleApiError } from "@/lib/validation/api";
import { runDueGenerationJobs } from "@/services/scheduler/generation-scheduler";

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const cronSecret = process.env.CRON_SECRET?.trim();
    const authHeader = req.headers.get("authorization");

    let actorId = "CRON_WORKER";
    let actorRole = "SYSTEM";

    if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
      // Authorised via CRON_SECRET
    } else {
      const actor = await requireRole("TRUSTEE");
      actorId = actor.id;
      actorRole = actor.role;
    }

    const body = await req.json().catch(() => ({}));
    const limit = typeof body?.limit === "number" && body.limit > 0 && body.limit <= 20 ? body.limit : 5;
    const examId = typeof body?.examId === "string" && body.examId.trim().length > 0 ? body.examId.trim() : undefined;

    const summary = await runDueGenerationJobs({ limit, examId, actorId, actorRole });
    return NextResponse.json(summary);
  } catch (err) {
    if (err instanceof Error && err.message.includes("Authentication")) {
      return apiError(401, "UNAUTHENTICATED", "Authentication or valid CRON_SECRET required", requestId);
    }
    return handleApiError(err, requestId);
  }
}
