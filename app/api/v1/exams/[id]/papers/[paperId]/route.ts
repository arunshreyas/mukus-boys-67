import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole, requireCentreAccess } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string; paperId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole(["TRUSTEE", "CENTRE_OPERATOR"]);
    const { id, paperId } = await context.params;

    const paper = await prisma.paper.findFirst({
      where: { id: paperId, examId: id },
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
        _count: { select: { paperQuestions: true } },
      },
    });

    if (!paper) {
      return apiError(404, "NOT_FOUND", "Paper not found", requestId);
    }

    if (actor.role === "CENTRE_OPERATOR") {
      await requireCentreAccess(paper.centreId);
    }

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_PAPER_META",
      resourceType: "Paper",
      resourceId: paper.id,
      outcome: "ALLOWED",
    });

    return NextResponse.json(paper);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
