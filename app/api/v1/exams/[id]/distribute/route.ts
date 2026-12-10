import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import { LifecycleError } from "@/services/exams/lifecycle";
import {
  DistributionError,
  getExamDistributionStats,
  prepareExamDistribution,
} from "@/services/distribution/distribution-service";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "ADMIN") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "ADMIN access required", requestId } },
        { status: 403 }
      );
    }
    const { id: examId } = await context.params;
    const stats = await getExamDistributionStats(examId);
    return NextResponse.json({ ...stats, requestId });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to fetch distribution stats", requestId } },
      { status: 500 }
    );
  }
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "ADMIN") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only ADMIN can distribute packages", requestId } },
        { status: 403 }
      );
    }
    const { id: examId } = await context.params;
    const result = await prepareExamDistribution({
      examId,
      actorId: actor.id,
      requestId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (error) {
    if (
      error instanceof AuthError ||
      error instanceof LifecycleError ||
      error instanceof DistributionError
    ) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Distribution failed", requestId } },
      { status: 500 }
    );
  }
}
