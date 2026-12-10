import crypto from "node:crypto";
import type {
  IncidentSeverity,
  IncidentStatus,
} from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

export class IncidentError extends Error {
  readonly status: 404 | 422;
  readonly code: string;

  constructor(status: 404 | 422, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function createSecurityIncident(params: {
  incidentType: string;
  severity: IncidentSeverity;
  examId?: string | null;
  centreId?: string | null;
  actorId?: string | null;
  auditLogId?: string | null;
  description: string;
  evidenceRefs?: Record<string, string | number | boolean | null>;
}) {
  return prisma.securityIncident.create({
    data: {
      incidentType: params.incidentType,
      severity: params.severity,
      status: "OPEN",
      examId: params.examId ?? null,
      centreId: params.centreId ?? null,
      actorId: params.actorId ?? null,
      auditLogId: params.auditLogId ?? null,
      description: params.description,
      evidenceRefs: params.evidenceRefs ?? undefined,
    },
  });
}

export async function listSecurityIncidents(params: {
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  examId?: string;
  page?: number;
  pageSize?: number;
}) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const where = {
    ...(params.status ? { status: params.status } : {}),
    ...(params.severity ? { severity: params.severity } : {}),
    ...(params.examId ? { examId: params.examId } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.securityIncident.findMany({
      where,
      orderBy: { detectedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.securityIncident.count({ where }),
  ]);

  return { items, total, page, pageSize };
}

export async function reviewSecurityIncident(params: {
  incidentId: string;
  status: IncidentStatus;
  reviewedBy: string;
  resolution: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const existing = await prisma.securityIncident.findUnique({
    where: { id: params.incidentId },
  });
  if (!existing) {
    throw new IncidentError(
      404,
      "INCIDENT_NOT_FOUND",
      "Security incident not found"
    );
  }

  const now = new Date();
  const updated = await prisma.securityIncident.update({
    where: { id: params.incidentId },
    data: {
      status: params.status,
      reviewedBy: params.reviewedBy,
      resolution: params.resolution,
      resolvedAt:
        params.status === "RESOLVED" || params.status === "DISMISSED"
          ? now
          : null,
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.reviewedBy,
    action: "SECURITY_INCIDENT_REVIEWED",
    resourceType: "SecurityIncident",
    resourceId: updated.id,
    outcome: "ALLOWED",
    metadata: {
      status: params.status,
      incidentType: updated.incidentType,
    },
  });

  return updated;
}
