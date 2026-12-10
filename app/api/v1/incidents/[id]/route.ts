import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireActiveUser, requireAnyRole } from "@/lib/auth/auth-service";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { prisma } from "@/lib/db/prisma";
import {
  IncidentError,
  reviewSecurityIncident,
} from "@/services/incidents/incident-service";
import { handleApiError } from "@/lib/validation/api";

const ReviewSchema = z.object({
  status: z.enum(["INVESTIGATING", "RESOLVED", "DISMISSED"]),
  resolution: z.string().min(3).max(2000),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id } = await context.params;

  try {
    const actor = await requireAnyRole(["ADMIN", "INVESTIGATOR", "TRUSTEE"]);

    const incident = await prisma.securityIncident.findUnique({ where: { id } });
    if (!incident) {
      await telemetry.log({
        statusCode: 404,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "INCIDENT_NOT_FOUND",
      });
      return NextResponse.json(
        { error: { code: "INCIDENT_NOT_FOUND", message: "Security incident not found", requestId } },
        { status: 404 }
      );
    }

    const [auditEvents, requestLogs, exam, centre] = await Promise.all([
      prisma.auditLog.findMany({
        where: {
          OR: [
            ...(incident.auditLogId ? [{ id: incident.auditLogId }] : []),
            ...(incident.actorId ? [{ actorId: incident.actorId }] : []),
            { resourceId: incident.id },
            ...(incident.examId ? [{ resourceId: incident.examId }] : []),
          ],
        },
        orderBy: [{ timestamp: "desc" }],
        take: 25,
        select: {
          id: true,
          requestId: true,
          actorId: true,
          actorRole: true,
          action: true,
          resourceType: true,
          resourceId: true,
          outcome: true,
          reasonCode: true,
          timestamp: true,
        },
      }),
      actor.role === "ADMIN" || actor.role === "INVESTIGATOR"
        ? prisma.apiRequestLog.findMany({
            where: {
              OR: [
                ...(incident.examId ? [{ examId: incident.examId }] : []),
                ...(incident.centreId ? [{ centreId: incident.centreId }] : []),
                ...(incident.actorId ? [{ actorId: incident.actorId }] : []),
              ],
            },
            orderBy: [{ timestamp: "desc" }],
            take: 20,
            select: {
              id: true,
              requestId: true,
              method: true,
              endpoint: true,
              statusCode: true,
              durationMs: true,
              actorRole: true,
              outcome: true,
              reasonCode: true,
              timestamp: true,
            },
          })
        : Promise.resolve([]),
      incident.examId
        ? prisma.exam.findUnique({
            where: { id: incident.examId },
            select: { id: true, name: true, status: true, releaseTime: true },
          })
        : Promise.resolve(null),
      incident.centreId
        ? prisma.centre.findUnique({
            where: { id: incident.centreId },
            select: { id: true, code: true, name: true, connectivityStatus: true },
          })
        : Promise.resolve(null),
    ]);

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId: incident.examId,
      centreId: incident.centreId,
    });

    return NextResponse.json({
      incident,
      exam,
      centre,
      auditEvents,
      requestLogs,
      requestId,
    });
  } catch (error) {
    await telemetry.log({
      statusCode: error instanceof AuthError ? error.status : 500,
      outcome: "DENIED",
      reasonCode: error instanceof Error ? error.message : "ERROR",
    });
    return handleApiError(error, requestId);
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id } = await context.params;
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "ADMIN" && actor.role !== "INVESTIGATOR") {
      await telemetry.log({
        statusCode: 403,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "FORBIDDEN",
      });
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "ADMIN or INVESTIGATOR required", requestId } },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = ReviewSchema.safeParse(body);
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

    const updated = await reviewSecurityIncident({
      incidentId: id,
      status: parsed.data.status,
      reviewedBy: actor.id,
      resolution: parsed.data.resolution,
      requestId,
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId: updated.examId,
      centreId: updated.centreId,
    });
    return NextResponse.json({ incident: updated, requestId });
  } catch (error) {
    await telemetry.log({
      statusCode: error instanceof AuthError || error instanceof IncidentError ? error.status : 500,
      outcome: "DENIED",
      reasonCode: error instanceof Error ? error.message : "ERROR",
    });
    if (error instanceof AuthError || error instanceof IncidentError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to update incident", requestId } },
      { status: 500 }
    );
  }
}
