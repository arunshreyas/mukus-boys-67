import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import {
  LeakError,
  runLeakInvestigation,
} from "@/services/investigation/leak-engine";

const CreateLeakSchema = z.object({
  examId: z.string().min(1),
  items: z.array(z.string().min(5)).min(1).max(120),
});

export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  try {
    const actor = await requireRole("INVESTIGATOR");
    const cases = await prisma.leakCase.findMany({
      orderBy: { createdAt: "desc" },
      take: 25,
      include: {
        attributionHypotheses: { orderBy: { rank: "asc" } },
        reports: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });
    return NextResponse.json({ cases, requestId });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  try {
    const actor = await requireRole("INVESTIGATOR");
    const body = await req.json().catch(() => null);
    const parsed = CreateLeakSchema.safeParse(body);
    if (!parsed.success) {
      await telemetry.log({
        statusCode: 422,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "VALIDATION_ERROR",
      });
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const leakCase = await runLeakInvestigation({
      examId: parsed.data.examId,
      submittedBy: actor.id,
      items: parsed.data.items,
      requestId,
    });
    await telemetry.log({
      statusCode: 201,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId: parsed.data.examId,
    });
    return NextResponse.json({ leakCase, requestId }, { status: 201 });
  } catch (err) {
    await telemetry.log({
      statusCode:
        err instanceof LeakError
          ? err.status
          : err && typeof err === "object" && "status" in err
          ? Number(err.status)
          : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
    });
    if (err instanceof LeakError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
