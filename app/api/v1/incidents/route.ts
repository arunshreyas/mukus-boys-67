import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type {
  IncidentSeverity,
  IncidentStatus,
} from "@/app/generated/prisma/client";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import { listSecurityIncidents } from "@/services/incidents/incident-service";

export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "ADMIN" && actor.role !== "INVESTIGATOR") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "ADMIN or INVESTIGATOR required", requestId } },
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
    return NextResponse.json({ ...data, requestId });
  } catch (error) {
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
