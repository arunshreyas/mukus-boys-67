import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type {
  IncidentSeverity,
  IncidentStatus,
} from "@/app/generated/prisma/client";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { listSecurityIncidents } from "@/services/incidents/incident-service";

export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  try {
    const actor = await requireActiveUser();
    if (
      actor.role !== "ADMIN" &&
      actor.role !== "INVESTIGATOR" &&
      actor.role !== "TRUSTEE"
    ) {
      await telemetry.log({
        statusCode: 403,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "FORBIDDEN",
      });
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "ADMIN, INVESTIGATOR, or TRUSTEE required", requestId } },
        { status: 403 }
      );
    }

    const url = new URL(req.url);
    const status = (url.searchParams.get("status") ?? undefined) as
      | IncidentStatus
      | undefined;
    const severity = (url.searchParams.get("severity") ?? undefined) as
      | IncidentSeverity
      | undefined;
    const examId = url.searchParams.get("examId") ?? undefined;
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("pageSize") ?? "25");

    const data = await listSecurityIncidents({
      status,
      severity,
      examId,
      page,
      pageSize,
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId: examId ?? null,
    });
    return NextResponse.json({ ...data, requestId });
  } catch (error) {
    await telemetry.log({
      statusCode: error instanceof AuthError ? error.status : 500,
      outcome: "DENIED",
      reasonCode: error instanceof Error ? error.message : "ERROR",
    });
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to list incidents", requestId } },
      { status: 500 }
    );
  }
}
