import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import { canAccessCentre } from "@/lib/auth/permissions";
import {
  CredentialError,
  enrollCentreCredential,
} from "@/services/credentials/centre-credentials";

const EnrollSchema = z.object({
  publicKeyPem: z.string().min(40),
  activateImmediately: z.boolean().optional().default(true),
  isDevKey: z.boolean().optional().default(false),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    const { id: centreId } = await context.params;
    if (!canAccessCentre(actor, centreId)) {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Access denied", requestId } },
        { status: 403 }
      );
    }

    const credentials = await prisma.centreCredential.findMany({
      where: { centreId },
      orderBy: { keyVersion: "desc" },
      select: {
        id: true,
        centreId: true,
        keyVersion: true,
        algorithm: true,
        publicKeyFingerprint: true,
        status: true,
        isDevKey: true,
        enrolledAt: true,
        activatedAt: true,
        revokedAt: true,
        revokedReason: true,
      },
    });

    return NextResponse.json({ credentials, requestId });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to list credentials", requestId } },
      { status: 500 }
    );
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "TRUSTEE") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only TRUSTEE can enroll centre credentials", requestId } },
        { status: 403 }
      );
    }

    const { id: centreId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = EnrollSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const credential = await enrollCentreCredential({
      centreId,
      publicKeyPem: parsed.data.publicKeyPem,
      activateImmediately: parsed.data.activateImmediately,
      isDevKey: parsed.data.isDevKey,
      createdBy: actor.id,
      requestId,
    });

    return NextResponse.json({ credential, requestId }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError || error instanceof CredentialError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to enroll credential", requestId } },
      { status: 500 }
    );
  }
}
