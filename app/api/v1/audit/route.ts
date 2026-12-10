import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { verifyAuditLogChain } from "@/lib/audit/verify-chain";

export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);

  try {
    const actor = await requireAnyRole(["TRUSTEE", "INVESTIGATOR"]);
    const url = new URL(req.url);
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? "25") || 25));
    const action = url.searchParams.get("action")?.trim() || undefined;
    const outcome = url.searchParams.get("outcome")?.trim() || undefined;
    const actorRole = url.searchParams.get("actorRole")?.trim() || undefined;
    const search = url.searchParams.get("search")?.trim() || undefined;
    const dateFrom = url.searchParams.get("dateFrom")?.trim() || undefined;
    const dateTo = url.searchParams.get("dateTo")?.trim() || undefined;

    const where: Record<string, unknown> = {};
    if (action) where.action = { contains: action, mode: "insensitive" };
    if (outcome) where.outcome = outcome;
    if (actorRole) where.actorRole = actorRole;
    if (search) {
      where.OR = [
        { action: { contains: search, mode: "insensitive" } },
        { resourceType: { contains: search, mode: "insensitive" } },
        { resourceId: { contains: search, mode: "insensitive" } },
        { requestId: { contains: search, mode: "insensitive" } },
        { reasonCode: { contains: search, mode: "insensitive" } },
      ];
    }
    if (dateFrom || dateTo) {
      where.timestamp = {
        ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
        ...(dateTo ? { lte: new Date(dateTo) } : {}),
      };
    }

    const [items, total, chainIntegrity] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: [{ timestamp: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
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
          previousHash: true,
          entryHash: true,
          timestamp: true,
        },
      }),
      prisma.auditLog.count({ where }),
      verifyAuditLogChain(),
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
      chainIntegrity,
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
