import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import {
  importCandidateRoster,
  parseCandidateRosterCsv,
} from "@/services/candidates/roster-service";

const ImportRosterSchema = z.object({
  csvText: z.string().min(10).max(2_000_000).optional(),
  candidates: z
    .array(
      z.object({
        rollNumber: z.string().trim().min(2).max(64),
        fullName: z.string().trim().min(2).max(120),
        centreCode: z.string().trim().min(2).max(32),
        seatNumber: z.number().int().min(1).max(50).optional(),
        eligibilityStatus: z.enum(["ELIGIBLE", "INELIGIBLE", "WITHHELD"]).optional(),
      })
    )
    .max(5000)
    .optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;
  try {
    const actor = await requirePermission("exams:configure");
    const url = new URL(req.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? "25") || 25));
    const search = (url.searchParams.get("search") ?? "").trim();

    const where = {
      examId,
      ...(search
        ? {
            OR: [
              { rollNumber: { contains: search, mode: "insensitive" as const } },
              { fullName: { contains: search, mode: "insensitive" as const } },
              { centre: { code: { contains: search, mode: "insensitive" as const } } },
            ],
          }
        : {}),
    };

    const [total, items, presentCount, activeAttempts, submittedAttempts] = await Promise.all([
      prisma.examCandidate.count({ where }),
      prisma.examCandidate.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: [{ centre: { code: "asc" } }, { seatNumber: "asc" }],
        select: {
          id: true,
          rollNumber: true,
          fullName: true,
          seatNumber: true,
          eligibilityStatus: true,
          attendanceStatus: true,
          operatorConfirmedAt: true,
          verifiedAt: true,
          centre: { select: { code: true, name: true, connectivityStatus: true } },
          workstation: { select: { code: true, operationalStatus: true } },
          attempt: { select: { id: true, attemptStatus: true, syncStatus: true } },
        },
      }),
      prisma.examCandidate.count({ where: { examId, attendanceStatus: "PRESENT" } }),
      prisma.candidateAttempt.count({ where: { examId, attemptStatus: "IN_PROGRESS" } }),
      prisma.candidateAttempt.count({
        where: { examId, attemptStatus: { in: ["SUBMITTED", "AUTO_SUBMITTED", "EVALUATED"] } },
      }),
    ]);

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });

    return NextResponse.json({
      examId,
      page,
      pageSize,
      total,
      summary: {
        registeredCandidates: total,
        presentCount,
        activeSessions: activeAttempts,
        submittedAttempts,
      },
      items,
      requestId,
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;
  try {
    const actor = await requirePermission("exams:configure");
    const body = await req.json().catch(() => null);
    const parsed = ImportRosterSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    let rows = parsed.data.candidates ?? [];
    let parseErrors: Array<{ line: number; message: string }> = [];
    if (parsed.data.csvText) {
      const csvParsed = parseCandidateRosterCsv(parsed.data.csvText);
      rows = [...rows, ...csvParsed.rows];
      parseErrors = csvParsed.parseErrors;
    }

    if (rows.length === 0) {
      return apiError(
        422,
        "EMPTY_ROSTER_IMPORT",
        parseErrors[0]?.message ?? "No valid candidate rows provided",
        requestId
      );
    }

    const result = await importCandidateRoster({
      examId,
      rows,
      actorId: actor.id,
      requestId,
    });

    await telemetry.log({
      statusCode: 201,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });

    return NextResponse.json({ ...result, parseErrors, requestId }, { status: 201 });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
