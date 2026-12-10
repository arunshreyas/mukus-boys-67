import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { requireAnyRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { apiError, handleApiError } from "@/lib/validation/api";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireAnyRole(["ADMIN", "TRUSTEE", "INVESTIGATOR"]);
    const { id } = await context.params;

    const exam = await prisma.exam.findUnique({
      where: { id },
      select: { id: true, name: true, status: true },
    });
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
      offlineCentreCodes: snapshots
        .filter((s) => s.connectivityStatus === "OFFLINE")
        .map((s) => s.centre.code),
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
