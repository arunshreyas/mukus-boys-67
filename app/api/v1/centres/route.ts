import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import { deriveEffectiveConnectivityStatus } from "@/services/centres/connectivity";

const centreListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  connectivityStatus: z.enum(["ONLINE", "OFFLINE", "UNKNOWN"]).optional(),
  connectivitySource: z.enum(["HEARTBEAT", "SIMULATION"]).optional(),
  search: z.string().trim().max(120).optional(),
});

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole(["TRUSTEE", "INVESTIGATOR"]);
    const parsed = centreListQuerySchema.safeParse(
      Object.fromEntries(req.nextUrl.searchParams.entries())
    );
    if (!parsed.success) {
      return apiError(422, "INVALID_QUERY", parsed.error.issues[0]?.message ?? "Invalid query", requestId);
    }

    const { page, pageSize, connectivityStatus, connectivitySource, search } = parsed.data;
    const where: Record<string, unknown> = {};
    if (connectivityStatus) where.connectivityStatus = connectivityStatus;
    if (connectivitySource) where.connectivitySource = connectivitySource;
    if (search) {
      where.OR = [
        { code: { contains: search, mode: "insensitive" } },
        { name: { contains: search, mode: "insensitive" } },
        { registeredLocation: { contains: search, mode: "insensitive" } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.centre.count({ where }),
      prisma.centre.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { code: "asc" },
        select: {
          id: true,
          code: true,
          name: true,
          registeredLocation: true,
          keyVersion: true,
          connectivityStatus: true,
          connectivitySource: true,
          lastHeartbeat: true,
          connectivityUpdatedAt: true,
          offlineSince: true,
          status: true,
        },
      }),
    ]);

    const now = new Date();
    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "LIST_CENTRES",
      resourceType: "Centre",
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      page,
      pageSize,
      total,
      items: items.map((c) => ({
        ...c,
        effectiveConnectivityStatus: deriveEffectiveConnectivityStatus(c, now),
      })),
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
