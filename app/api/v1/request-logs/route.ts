import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { startRequestTelemetry } from "@/lib/audit/request-logger";

export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);

  try {
    const actor = await requireAnyRole(["TRUSTEE", "INVESTIGATOR"]);
    const url = new URL(req.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? "25") || 25));
    const method = url.searchParams.get("method")?.trim().toUpperCase() || undefined;
    const outcome = url.searchParams.get("outcome")?.trim().toUpperCase() || undefined;
    const statusCodeRaw = url.searchParams.get("statusCode")?.trim();
    const statusCode = statusCodeRaw ? Number(statusCodeRaw) : undefined;
    const endpoint = url.searchParams.get("endpoint")?.trim() || undefined;
    const search = url.searchParams.get("search")?.trim() || undefined;
    const dateFrom = url.searchParams.get("dateFrom")?.trim() || undefined;
    const dateTo = url.searchParams.get("dateTo")?.trim() || undefined;

    const where: Record<string, unknown> = {};
    if (method) where.method = method;
    if (outcome) where.outcome = outcome;
    if (statusCode && Number.isInteger(statusCode)) where.statusCode = statusCode;
    if (endpoint) where.endpoint = { contains: endpoint, mode: "insensitive" };
    if (search) {
      where.OR = [
        { requestId: { contains: search, mode: "insensitive" } },
        { endpoint: { contains: search, mode: "insensitive" } },
        { reasonCode: { contains: search, mode: "insensitive" } },
        { actorRole: { contains: search, mode: "insensitive" } },
        { examId: { contains: search, mode: "insensitive" } },
      ];
    }
    if (dateFrom || dateTo) {
      where.timestamp = {
        ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
        ...(dateTo ? { lte: new Date(dateTo) } : {}),
      };
    }

    const [total, items, outcomeSummary] = await Promise.all([
      prisma.apiRequestLog.count({ where }),
      prisma.apiRequestLog.findMany({
        where,
        orderBy: [{ timestamp: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.apiRequestLog.groupBy({
        by: ["outcome"],
        _count: { _all: true },
      }),
    ]);

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      items,
      total,
      page,
      pageSize,
      summary: Object.fromEntries(outcomeSummary.map((s) => [s.outcome, s._count._all])),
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
