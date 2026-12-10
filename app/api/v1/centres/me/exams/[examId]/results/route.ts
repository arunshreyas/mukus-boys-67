import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  PhysicalResultError,
  submitIndividualPhysicalResult,
} from "@/services/evaluation/physical-results";

const SingleResultSchema = z.object({
  registrationCode: z.string().min(2).max(64),
  score: z.number().int().min(0),
  maxScore: z.number().int().min(1),
  attendanceStatus: z.string().max(32).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return NextResponse.json(
        { error: { code: "CENTRE_REQUIRED", message: "No centre assigned", requestId } },
        { status: 403 }
      );
    }
    const { examId } = await context.params;
    const [batches, enrollments] = await Promise.all([
      prisma.physicalResultBatch.findMany({
        where: { examId, centreId: actor.centreId },
        orderBy: { uploadedAt: "desc" },
        take: 20,
      }),
      prisma.examEnrollment.findMany({
        where: { examId, centreId: actor.centreId, deliveryMode: "PHYSICAL" },
        select: {
          id: true,
          attendanceStatus: true,
          student: {
            select: {
              name: true,
              studentProfile: { select: { registrationCode: true } },
            },
          },
          result: {
            select: {
              id: true,
              score: true,
              maxScore: true,
              publicationStatus: true,
              evaluatedAt: true,
            },
          },
        },
      }),
    ]);

    return NextResponse.json({ batches, enrollments, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("CENTRE_OPERATOR");
    if (!actor.centreId) {
      return NextResponse.json(
        { error: { code: "CENTRE_REQUIRED", message: "No centre assigned", requestId } },
        { status: 403 }
      );
    }
    const { examId } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = SingleResultSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const result = await submitIndividualPhysicalResult({
      examId,
      centreId: actor.centreId,
      operatorId: actor.id,
      registrationCode: parsed.data.registrationCode,
      score: parsed.data.score,
      maxScore: parsed.data.maxScore,
      attendanceStatus: parsed.data.attendanceStatus,
      requestId,
    });
    return NextResponse.json({ result, requestId }, { status: 201 });
  } catch (err) {
    if (err instanceof PhysicalResultError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, requestId } },
        { status: err.status }
      );
    }
    return handleApiError(err, requestId);
  }
}
