import crypto from "node:crypto";
import type { WorkstationOperationalStatus } from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";

export const WORKSTATIONS_PER_CENTRE = 50;
export const EXPECTED_TOTAL_WORKSTATIONS = 25_000;

export class WorkstationError extends Error {
  readonly status: 401 | 403 | 404 | 409 | 422;
  readonly code: string;

  constructor(
    status: 401 | 403 | 404 | 409 | 422,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getWorkstationProvisioningSecret(): { secret: string; isDev: boolean } {
  const configured = process.env.WORKSTATION_PROVISIONING_SECRET;
  if (configured && configured.length >= 16) {
    return { secret: configured, isDev: false };
  }
  if (process.env.NODE_ENV === "production") {
    throw new WorkstationError(
      422,
      "WORKSTATION_SECRET_MISSING",
      "WORKSTATION_PROVISIONING_SECRET is required in production"
    );
  }
  return {
    secret: "ghost-paper-dev-only-workstation-secret-v1",
    isDev: true,
  };
}

export function formatWorkstationCode(centreCode: string, seatNumber: number): string {
  if (seatNumber < 1 || seatNumber > WORKSTATIONS_PER_CENTRE) {
    throw new WorkstationError(
      422,
      "INVALID_SEAT_NUMBER",
      `Seat number must be between 1 and ${WORKSTATIONS_PER_CENTRE}`
    );
  }
  return `${centreCode}-PC-${String(seatNumber).padStart(3, "0")}`;
}

export function hashWorkstationSecret(secret: string): string {
  return crypto.createHash("sha256").update(secret, "utf8").digest("hex");
}

/**
 * Derives a unique per-device demonstration credential for seeded dev/demo runs.
 * Every workstation gets its own distinct device token (never a shared password).
 */
export function deriveDevWorkstationSecret(
  workstationCode: string,
  credentialVersion = 1
): string {
  const { secret } = getWorkstationProvisioningSecret();
  return crypto
    .createHmac("sha256", secret)
    .update(`ws-dev-v${credentialVersion}:${workstationCode}`)
    .digest("base64url")
    .slice(0, 32);
}

export function verifyWorkstationSecret(
  providedSecret: string,
  storedHashHex: string
): boolean {
  if (!providedSecret || !storedHashHex || storedHashHex.length !== 64) {
    return false;
  }
  const actualBuf = Buffer.from(hashWorkstationSecret(providedSecret), "hex");
  const expectedBuf = Buffer.from(storedHashHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export async function authenticateWorkstationDevice(params: {
  workstationCode: string;
  deviceSecret: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const code = params.workstationCode.trim().toUpperCase();

  const workstation = await prisma.workstation.findUnique({
    where: { code },
    include: {
      centre: {
        select: {
          id: true,
          code: true,
          name: true,
          registeredLocation: true,
          connectivityStatus: true,
          connectivitySource: true,
          status: true,
        },
      },
    },
  });

  if (!workstation) {
    await recordAuditEvent({
      requestId,
      action: "WORKSTATION_AUTH",
      resourceType: "Workstation",
      resourceId: code,
      outcome: "DENIED",
      reasonCode: "WORKSTATION_NOT_FOUND",
    });
    throw new WorkstationError(401, "WORKSTATION_AUTH_FAILED", "Invalid workstation credentials");
  }

  if (workstation.registrationStatus !== "REGISTERED") {
    await recordAuditEvent({
      requestId,
      actorId: workstation.id,
      actorRole: "WORKSTATION_DEVICE",
      action: "WORKSTATION_AUTH",
      resourceType: "Workstation",
      resourceId: workstation.id,
      outcome: "DENIED",
      reasonCode: `WORKSTATION_${workstation.registrationStatus}`,
    });
    throw new WorkstationError(
      403,
      "WORKSTATION_REVOKED_OR_SUSPENDED",
      `Workstation ${code} is ${workstation.registrationStatus}`
    );
  }

  const valid = verifyWorkstationSecret(params.deviceSecret, workstation.credentialHash);
  if (!valid) {
    await recordAuditEvent({
      requestId,
      actorId: workstation.id,
      actorRole: "WORKSTATION_DEVICE",
      action: "WORKSTATION_AUTH",
      resourceType: "Workstation",
      resourceId: workstation.id,
      outcome: "DENIED",
      reasonCode: "INVALID_DEVICE_CREDENTIAL",
    });
    throw new WorkstationError(401, "WORKSTATION_AUTH_FAILED", "Invalid workstation credentials");
  }

  const now = new Date();
  await prisma.workstation.update({
    where: { id: workstation.id },
    data: { lastHeartbeat: now, localNetworkOnline: true },
  });

  return {
    workstationId: workstation.id,
    code: workstation.code,
    seatNumber: workstation.seatNumber,
    centreId: workstation.centreId,
    centreCode: workstation.centre.code,
    centreName: workstation.centre.name,
    centreLocation: workstation.centre.registeredLocation,
    centreConnectivityStatus: workstation.centre.connectivityStatus,
    registrationStatus: workstation.registrationStatus,
    operationalStatus: workstation.operationalStatus,
    credentialKeyId: workstation.credentialKeyId,
    credentialVersion: workstation.credentialVersion,
    currentExamId: workstation.currentExamId,
  };
}

export async function provisionAllCentreWorkstations(params?: {
  seatsPerCentre?: number;
}) {
  const seatsPerCentre = params?.seatsPerCentre ?? WORKSTATIONS_PER_CENTRE;
  const centres = await prisma.centre.findMany({
    where: { status: "ACTIVE" },
    orderBy: { code: "asc" },
    select: { id: true, code: true },
  });

  const existingCodes = new Set(
    (
      await prisma.workstation.findMany({
        select: { code: true },
      })
    ).map((w) => w.code)
  );

  const toCreate: Array<{
    centreId: string;
    seatNumber: number;
    code: string;
    credentialHash: string;
    credentialKeyId: string;
    credentialVersion: number;
  }> = [];

  for (const centre of centres) {
    for (let seat = 1; seat <= seatsPerCentre; seat++) {
      const code = formatWorkstationCode(centre.code, seat);
      if (existingCodes.has(code)) continue;
      const deviceSecret = deriveDevWorkstationSecret(code, 1);
      toCreate.push({
        centreId: centre.id,
        seatNumber: seat,
        code,
        credentialHash: hashWorkstationSecret(deviceSecret),
        credentialKeyId: `dev-ws-${code.toLowerCase()}-v1`,
        credentialVersion: 1,
      });
    }
  }

  let created = 0;
  for (let i = 0; i < toCreate.length; i += 1000) {
    const batch = toCreate.slice(i, i + 1000);
    const res = await prisma.workstation.createMany({
      data: batch,
      skipDuplicates: true,
    });
    created += res.count;
  }

  const totalCount = await prisma.workstation.count();
  return {
    centresCount: centres.length,
    createdCount: created,
    totalWorkstations: totalCount,
  };
}

export async function listCentreWorkstations(params: {
  centreId: string;
  examId?: string;
}) {
  const workstations = await prisma.workstation.findMany({
    where: { centreId: params.centreId },
    orderBy: { seatNumber: "asc" },
    select: {
      id: true,
      code: true,
      seatNumber: true,
      credentialKeyId: true,
      credentialVersion: true,
      registrationStatus: true,
      operationalStatus: true,
      localNetworkOnline: true,
      lastHeartbeat: true,
      currentExamId: true,
      examCandidates: params.examId
        ? {
            where: { examId: params.examId },
            select: {
              id: true,
              rollNumber: true,
              fullName: true,
              attendanceStatus: true,
              eligibilityStatus: true,
              operatorConfirmedAt: true,
              attempt: {
                select: {
                  id: true,
                  attemptStatus: true,
                  startedAt: true,
                  submittedAt: true,
                  syncStatus: true,
                },
              },
            },
          }
        : false,
    },
  });

  return workstations.map((w) => ({
    ...w,
    candidate: Array.isArray(w.examCandidates) ? (w.examCandidates[0] ?? null) : null,
    examCandidates: undefined,
  }));
}

export async function rotateWorkstationCredential(params: {
  workstationId: string;
  centreId: string;
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const ws = await prisma.workstation.findUnique({
    where: { id: params.workstationId },
  });
  if (!ws || ws.centreId !== params.centreId) {
    throw new WorkstationError(404, "WORKSTATION_NOT_FOUND", "Workstation not found at this centre");
  }

  const nextVersion = ws.credentialVersion + 1;
  const freshSecret = crypto.randomBytes(24).toString("base64url");
  const nextKeyId = `ws-${ws.code.toLowerCase()}-v${nextVersion}`;

  await prisma.workstation.update({
    where: { id: ws.id },
    data: {
      credentialHash: hashWorkstationSecret(freshSecret),
      credentialKeyId: nextKeyId,
      credentialVersion: nextVersion,
      registrationStatus: "REGISTERED",
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    action: "ROTATE_WORKSTATION_CREDENTIAL",
    resourceType: "Workstation",
    resourceId: ws.id,
    outcome: "ALLOWED",
    metadata: {
      centreId: params.centreId,
      workstationCode: ws.code,
      credentialVersion: nextVersion,
    },
  });

  return {
    workstationId: ws.id,
    code: ws.code,
    credentialKeyId: nextKeyId,
    credentialVersion: nextVersion,
    oneTimeDeviceSecret: freshSecret,
  };
}

export async function updateWorkstationOperationalStatus(params: {
  workstationId: string;
  operationalStatus: WorkstationOperationalStatus;
  currentExamId?: string | null;
}) {
  return prisma.workstation.update({
    where: { id: params.workstationId },
    data: {
      operationalStatus: params.operationalStatus,
      ...(params.currentExamId !== undefined ? { currentExamId: params.currentExamId } : {}),
      lastHeartbeat: new Date(),
    },
  });
}
