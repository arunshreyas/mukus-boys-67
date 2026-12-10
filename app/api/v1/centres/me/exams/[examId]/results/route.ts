import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";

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

export async function POST() {
  return NextResponse.json(
    {
      error: {
        code: "PRINTED_EXAMS_RETIRED",
        message: "Physical/printed examination result entry is retired. All centres conduct digital examinations synced via SyncBundle.",
        requestId: crypto.randomUUID(),
      },
    },
    { status: 403 }
  );
}
