import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole(["TRUSTEE", "CENTRE_OPERATOR"]);
    const { id } = await context.params;

    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") ?? "1") || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.nextUrl.searchParams.get("pageSize") ?? "20") || 20));

    const where: Record<string, unknown> = { examId: id };
    if (actor.role === "CENTRE_OPERATOR") {
      if (!actor.centreId) {
        return apiError(403, "NO_ASSIGNED_CENTRE", "Centre operator has no assigned centre", requestId);
      }
      where.centreId = actor.centreId;
    }

    const [total, papers] = await Promise.all([
      prisma.paper.count({ where }),
      prisma.paper.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { setName: "asc" },
        select: {
          id: true,
          examId: true,
          centreId: true,
          setName: true,
          status: true,
          questionSetHash: true,
          expectedScoreNegativeOne: true,
          expectedScoreZero: true,
          expectedScorePositiveOne: true,
          createdAt: true,
          centre: { select: { code: true, name: true } },
        },
      }),
    ]);

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "LIST_EXAM_PAPERS_META",
      resourceType: "Exam",
      resourceId: id,
      outcome: "ALLOWED",
    });

    return NextResponse.json({ page, pageSize, total, items: papers });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
