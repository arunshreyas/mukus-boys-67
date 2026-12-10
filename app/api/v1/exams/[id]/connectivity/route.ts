import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole, requireRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";
import {
  captureReleaseConnectivitySnapshot,
  getConnectivityStats,
  simulateConnectivity,
} from "@/services/centres/connectivity";

const captureSchema = z.object({
  simulateOfflineCount: z.number().int().min(0).max(500).optional(),
  seed: z.string().trim().min(1).max(128).optional(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole(["TRUSTEE", "INVESTIGATOR"]);
    const { id } = await context.params;

    const [exam, liveStats] = await Promise.all([
      prisma.exam.findUnique({
        where: { id },
        select: { id: true, name: true, status: true },
      }),
      getConnectivityStats(),
    ]);
    if (!exam) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    const latest = await prisma.examConnectivitySnapshot.findFirst({
      where: { examId: id },
      orderBy: { snapshotAt: "desc" },
      select: { snapshotAt: true, snapshotSeed: true },
    });

    if (!latest) {
      return NextResponse.json({
        examId: exam.id,
        examStatus: exam.status,
        hasSnapshot: false,
        total: 0,
        online: 0,
        offline: 0,
        unknown: 0,
        liveStats,
      });
    }

    const snapshots = await prisma.examConnectivitySnapshot.findMany({
      where: { examId: id, snapshotAt: latest.snapshotAt },
      select: {
        centreId: true,
        connectivityStatus: true,
        connectivitySource: true,
        lastHeartbeat: true,
        centre: { select: { code: true, name: true } },
      },
      orderBy: { centre: { code: "asc" } },
    });

    let online = 0;
    let offline = 0;
    let unknown = 0;
    for (const s of snapshots) {
      if (s.connectivityStatus === "ONLINE") online++;
      else if (s.connectivityStatus === "OFFLINE") offline++;
      else unknown++;
    }

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "GET_EXAM_CONNECTIVITY",
      resourceType: "Exam",
      resourceId: id,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      examId: exam.id,
      examStatus: exam.status,
      hasSnapshot: true,
      snapshotAt: latest.snapshotAt,
      snapshotSeed: latest.snapshotSeed,
      total: snapshots.length,
      online,
      offline,
      unknown,
      liveStats,
      offlineCentreCodes: snapshots
        .filter((s) => s.connectivityStatus === "OFFLINE")
        .map((s) => s.centre.code),
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("TRUSTEE");
    const { id: examId } = await context.params;

    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      select: { id: true },
    });
    if (!exam) {
      return apiError(404, "NOT_FOUND", "Exam not found", requestId);
    }

    const body = await req.json().catch(() => ({}));
    const parsed = captureSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid payload", requestId);
    }

    let simulated: { seed: string; total: number; online: number; offline: number } | null = null;
    if (parsed.data.simulateOfflineCount !== undefined) {
      if (process.env.NODE_ENV === "production") {
        return apiError(
          403,
          "SIMULATION_DISABLED_IN_PRODUCTION",
          "Connectivity simulation is restricted to non-production environments",
          requestId
        );
      }
      simulated = await simulateConnectivity({
        seed: parsed.data.seed,
        offlineCount: parsed.data.simulateOfflineCount,
      });
    }

    const snapshot = await captureReleaseConnectivitySnapshot(examId, parsed.data.seed);
    const liveStats = await getConnectivityStats();

    await recordAuditEvent({
      requestId,
      actorId: actor.id,
      actorRole: actor.role,
      action: "CAPTURE_EXAM_CONNECTIVITY_SNAPSHOT",
      resourceType: "Exam",
      resourceId: examId,
      outcome: "ALLOWED",
      metadata: {
        simulated: Boolean(simulated),
        snapshotAt: snapshot.snapshotAt.toISOString(),
        online: snapshot.online,
        offline: snapshot.offline,
        unknown: snapshot.unknown,
      },
    });

    return NextResponse.json({
      examId,
      simulated,
      snapshot,
      liveStats,
      requestId,
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
