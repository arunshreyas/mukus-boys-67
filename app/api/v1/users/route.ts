import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { requirePermission } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import {
  apiError,
  createUserSchema,
  handleApiError,
  userListQuerySchema,
} from "@/lib/validation/api";

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  try {
    const actor = await requirePermission("users:read");
    const parsed = userListQuerySchema.safeParse(
      Object.fromEntries(req.nextUrl.searchParams.entries())
    );
    if (!parsed.success) {
      await telemetry.log({
        statusCode: 422,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "INVALID_QUERY",
      });
      return apiError(422, "INVALID_QUERY", parsed.error.issues[0]?.message ?? "Invalid query", requestId);
    }

    const { page, pageSize, role, status, search } = parsed.data;
    const where: Record<string, unknown> = {};
    if (role) where.role = role;
    if (status) where.status = status;
    if (search) {
      where.OR = [
        { email: { contains: search, mode: "insensitive" } },
        { name: { contains: search, mode: "insensitive" } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          status: true,
          centreId: true,
          isSynthetic: true,
          identityLinked: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "LIST_USERS",
      resourceType: "User",
      outcome: "ALLOWED",
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });

    return NextResponse.json({ page, pageSize, total, items });
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "LIST_USERS",
      resourceType: "User",
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requirePermission("users:provision");
    const body = await req.json().catch(() => null);
    const parsed = createUserSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    const data = parsed.data;
    const emailNorm = data.email.toLowerCase();

    if ((data.role as string) === "TRUSTEE" || (data.role as string) === "ADMIN") {
      return apiError(
        403,
        "TRUSTEE_GOVERNANCE_PROTECTED",
        "Voting TRUSTEE identities and retired ADMIN accounts cannot be created via user management",
        requestId
      );
    }

    if (data.role === "CENTRE_OPERATOR" && !data.centreId) {
      return apiError(422, "CENTRE_REQUIRED", "CENTRE_OPERATOR requires centreId", requestId);
    }

    if (data.centreId) {
      const centre = await prisma.centre.findUnique({ where: { id: data.centreId } });
      if (!centre) {
        return apiError(422, "INVALID_CENTRE", "Referenced centre does not exist", requestId);
      }
    }

    const duplicateEmail = await prisma.user.findUnique({ where: { email: emailNorm } });
    if (duplicateEmail) {
      return apiError(409, "DUPLICATE_EMAIL", "A user with this email already exists", requestId);
    }

    if (data.clerkId) {
      const duplicateClerk = await prisma.user.findUnique({ where: { clerkId: data.clerkId } });
      if (duplicateClerk) {
        return apiError(409, "DUPLICATE_CLERK_ID", "This Clerk identity is already linked", requestId);
      }
    }

    const created = await prisma.user.create({
      data: {
        email: emailNorm,
        name: data.name,
        role: data.role,
        centreId: data.centreId ?? null,
        clerkId: data.clerkId ?? null,
        status: data.status,
        isSynthetic: data.isSynthetic,
        identityLinked: Boolean(data.clerkId),
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        status: true,
        centreId: true,
        isSynthetic: true,
        identityLinked: true,
        createdAt: true,
      },
    });

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "PROVISION_USER",
      resourceType: "User",
      resourceId: created.id,
      outcome: "ALLOWED",
      metadata: { role: created.role },
    });

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    await recordAuditEvent({
      requestId,
      action: "PROVISION_USER",
      resourceType: "User",
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "FORBIDDEN",
    });
    return handleApiError(err, requestId);
  }
}
