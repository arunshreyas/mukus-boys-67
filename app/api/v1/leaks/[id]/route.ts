import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { handleApiError } from "@/lib/validation/api";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id } = await context.params;

  try {
    const actor = await requireAnyRole(["INVESTIGATOR", "TRUSTEE"]);

    const leakCase = await prisma.leakCase.findUnique({
      where: { id },
      include: {
        evidences: { orderBy: { itemIndex: "asc" } },
        matches: { orderBy: [{ evidenceIndex: "asc" }, { similarity: "desc" }] },
        attributionHypotheses: { orderBy: { rank: "asc" } },
        reports: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!leakCase) {
      await telemetry.log({
        statusCode: 404,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "LEAK_CASE_NOT_FOUND",
      });
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Leak case not found", requestId } },
        { status: 404 }
      );
    }

    const matchedQIds = Array.from(
      new Set(
        leakCase.matches
          .map((m) => m.questionId)
          .filter((q): q is string => Boolean(q))
      )
    );

    const [exam, matchedQuestions] = await Promise.all([
      prisma.exam.findUnique({
        where: { id: leakCase.examId },
        select: { id: true, name: true, status: true, releaseTime: true },
      }),
      matchedQIds.length > 0
        ? prisma.question.findMany({
            where: { id: { in: matchedQIds } },
            select: {
              id: true,
              setterId: true,
              version: true,
              topic: { select: { code: true, name: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    const qMetaById = Object.fromEntries(matchedQuestions.map((q) => [q.id, q]));

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId: leakCase.examId,
    });

    return NextResponse.json({
      leakCase,
      exam,
      matchedQuestionMetadata: qMetaById,
      requestId,
    });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}
