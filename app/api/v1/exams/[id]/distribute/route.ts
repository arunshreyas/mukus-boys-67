import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import { LifecycleError } from "@/services/exams/lifecycle";
import {
  DistributionError,
  getExamDistributionStats,
  prepareExamDistribution,
} from "@/services/distribution/distribution-service";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "TRUSTEE") {
      await telemetry.log({
        statusCode: 403,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "FORBIDDEN",
        examId,
      });
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "TRUSTEE access required", requestId } },
        { status: 403 }
      );
    }
    const stats = await getExamDistributionStats(examId);
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });
    return NextResponse.json({ ...stats, requestId });
  } catch (error) {
    await telemetry.log({
      statusCode: error instanceof AuthError ? error.status : 500,
      outcome: "DENIED",
      reasonCode: error instanceof Error ? error.message : "ERROR",
      examId,
    });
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
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "TRUSTEE") {
      await telemetry.log({
        statusCode: 403,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "FORBIDDEN",
        examId,
      });
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only TRUSTEE can distribute packages", requestId } },
        { status: 403 }
      );
    }
    const result = await prepareExamDistribution({
      examId,
      actorId: actor.id,
      requestId,
    });
    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });
    return NextResponse.json({ ...result, requestId });
  } catch (error) {
    await telemetry.log({
      statusCode:
        error instanceof AuthError ||
        error instanceof LifecycleError ||
        error instanceof DistributionError
          ? error.status
          : 500,
      outcome: "DENIED",
      reasonCode: error instanceof Error ? error.message : "ERROR",
      examId,
    });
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
