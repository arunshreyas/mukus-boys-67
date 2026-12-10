import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireActiveUser } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";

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
    const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? "25")));
    const action = url.searchParams.get("action") ?? undefined;
    const outcome = url.searchParams.get("outcome") ?? undefined;

    const where = {
      ...(action ? { action: { contains: action } } : {}),
      ...(outcome ? { outcome } : {}),
    };

    const [items, total] = await Promise.all([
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
    ]);

    return NextResponse.json({ items, total, page, pageSize, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
