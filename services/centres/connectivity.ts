import crypto from "node:crypto";
import type {
  ConnectivitySource,
  ConnectivityStatus,
} from "@/app/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";

export const DEFAULT_HEARTBEAT_INTERVAL_SECONDS = 30;
export const DEFAULT_OFFLINE_TIMEOUT_SECONDS = 90;

export interface CentreConnectivityInfo {
  centreId: string;
  code: string;
  name: string;
  registeredLocation: string;
  effectiveStatus: ConnectivityStatus;
  storedStatus: ConnectivityStatus;
  connectivitySource: ConnectivitySource | null;
  lastHeartbeat: Date | null;
  connectivityUpdatedAt: Date | null;
  offlineSince: Date | null;
}

export interface ConnectivityStats {
  total: number;
  online: number;
  offline: number;
  unknown: number;
  bySource: {
    HEARTBEAT: number;
    SIMULATION: number;
    NONE: number;
  };
  timeoutSeconds: number;
}

export function deriveEffectiveConnectivityStatus(
  record: {
    connectivityStatus: ConnectivityStatus;
    connectivitySource: ConnectivitySource | null;
    lastHeartbeat: Date | null;
  },
  now: Date = new Date(),
  timeoutSeconds: number = DEFAULT_OFFLINE_TIMEOUT_SECONDS
): ConnectivityStatus {
  if (record.connectivitySource === "HEARTBEAT") {
    if (!record.lastHeartbeat) return "UNKNOWN";
    const ageMs = now.getTime() - record.lastHeartbeat.getTime();
    return ageMs <= timeoutSeconds * 1000 ? "ONLINE" : "OFFLINE";
  }
  if (record.connectivitySource === "SIMULATION") {
    return record.connectivityStatus;
  }
  return "UNKNOWN";
}

function createSeededRng(seed: string): () => number {
  let state = crypto.createHash("sha256").update(seed, "utf8").digest().readUInt32BE(0) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure seeded selection of offline centre IDs (Fisher-Yates shuffle).
 */
export function selectSimulatedOfflineCentreIds(
  centreIds: readonly string[],
  offlineCount = 100,
  seed = "ghost-paper-connectivity-2026"
): { offlineIds: Set<string>; onlineIds: Set<string> } {
  if (offlineCount < 0 || offlineCount > centreIds.length) {
    throw new Error(`Invalid offlineCount=${offlineCount} for ${centreIds.length} centres`);
  }
  const sorted = [...centreIds].sort();
  const rng = createSeededRng(seed);
  for (let i = sorted.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  }
  const offlineIds = new Set(sorted.slice(0, offlineCount));
  const onlineIds = new Set(sorted.slice(offlineCount));
  return { offlineIds, onlineIds };
}

export async function getCentreConnectivity(
  centreId: string,
  timeoutSeconds = DEFAULT_OFFLINE_TIMEOUT_SECONDS
): Promise<CentreConnectivityInfo | null> {
  const c = await prisma.centre.findUnique({
    where: { id: centreId },
    select: {
      id: true,
      code: true,
      name: true,
      registeredLocation: true,
      connectivityStatus: true,
      connectivitySource: true,
      lastHeartbeat: true,
      connectivityUpdatedAt: true,
      offlineSince: true,
    },
  });
  if (!c) return null;
  return {
    centreId: c.id,
    code: c.code,
    name: c.name,
    registeredLocation: c.registeredLocation,
    effectiveStatus: deriveEffectiveConnectivityStatus(c, new Date(), timeoutSeconds),
    storedStatus: c.connectivityStatus,
    connectivitySource: c.connectivitySource,
    lastHeartbeat: c.lastHeartbeat,
    connectivityUpdatedAt: c.connectivityUpdatedAt,
    offlineSince: c.offlineSince,
  };
}

export async function getConnectivityStats(
  timeoutSeconds = DEFAULT_OFFLINE_TIMEOUT_SECONDS
): Promise<ConnectivityStats> {
  const centres = await prisma.centre.findMany({
    select: {
      connectivityStatus: true,
      connectivitySource: true,
      lastHeartbeat: true,
    },
  });
  const now = new Date();
  let online = 0;
  let offline = 0;
  let unknown = 0;
  let hb = 0;
  let sim = 0;
  let none = 0;

  for (const c of centres) {
    const eff = deriveEffectiveConnectivityStatus(c, now, timeoutSeconds);
    if (eff === "ONLINE") online++;
    else if (eff === "OFFLINE") offline++;
    else unknown++;

    if (c.connectivitySource === "HEARTBEAT") hb++;
    else if (c.connectivitySource === "SIMULATION") sim++;
    else none++;
  }

  return {
    total: centres.length,
    online,
    offline,
    unknown,
    bySource: { HEARTBEAT: hb, SIMULATION: sim, NONE: none },
    timeoutSeconds,
  };
}

export async function getOnlineCentres(
  timeoutSeconds = DEFAULT_OFFLINE_TIMEOUT_SECONDS
): Promise<CentreConnectivityInfo[]> {
  const centres = await prisma.centre.findMany({ orderBy: { code: "asc" } });
  const now = new Date();
  return centres
    .map((c) => ({
      centreId: c.id,
      code: c.code,
      name: c.name,
      registeredLocation: c.registeredLocation,
      effectiveStatus: deriveEffectiveConnectivityStatus(c, now, timeoutSeconds),
      storedStatus: c.connectivityStatus,
      connectivitySource: c.connectivitySource,
      lastHeartbeat: c.lastHeartbeat,
      connectivityUpdatedAt: c.connectivityUpdatedAt,
      offlineSince: c.offlineSince,
    }))
    .filter((c) => c.effectiveStatus === "ONLINE");
}

export async function getOfflineCentres(
  timeoutSeconds = DEFAULT_OFFLINE_TIMEOUT_SECONDS
): Promise<CentreConnectivityInfo[]> {
  const centres = await prisma.centre.findMany({ orderBy: { code: "asc" } });
  const now = new Date();
  return centres
    .map((c) => ({
      centreId: c.id,
      code: c.code,
      name: c.name,
      registeredLocation: c.registeredLocation,
      effectiveStatus: deriveEffectiveConnectivityStatus(c, now, timeoutSeconds),
      storedStatus: c.connectivityStatus,
      connectivitySource: c.connectivitySource,
      lastHeartbeat: c.lastHeartbeat,
      connectivityUpdatedAt: c.connectivityUpdatedAt,
      offlineSince: c.offlineSince,
    }))
    .filter((c) => c.effectiveStatus === "OFFLINE");
}

export async function recordHeartbeat(
  centreId: string,
  now: Date = new Date()
) {
  return prisma.centre.update({
    where: { id: centreId },
    data: {
      connectivityStatus: "ONLINE",
      connectivitySource: "HEARTBEAT",
      lastHeartbeat: now,
      connectivityUpdatedAt: now,
      offlineSince: null,
    },
    select: {
      id: true,
      code: true,
      connectivityStatus: true,
      connectivitySource: true,
      lastHeartbeat: true,
      connectivityUpdatedAt: true,
      offlineSince: true,
    },
  });
}

export async function updateConnectivityStatus(
  centreId: string,
  status: ConnectivityStatus,
  source: ConnectivitySource,
  now: Date = new Date()
) {
  return prisma.centre.update({
    where: { id: centreId },
    data: {
      connectivityStatus: status,
      connectivitySource: source,
      connectivityUpdatedAt: now,
      offlineSince: status === "OFFLINE" ? now : null,
    },
  });
}

/**
 * Reproducibly simulates exactly `offlineCount` (default 100) OFFLINE centres
 * and the remainder ONLINE, without fabricating heartbeat timestamps.
 */
export async function simulateConnectivity(params: {
  seed?: string;
  offlineCount?: number;
} = {}): Promise<{ seed: string; total: number; online: number; offline: number }> {
  const seed = params.seed ?? "ghost-paper-connectivity-2026";
  const offlineCount = params.offlineCount ?? 100;
  const centres = await prisma.centre.findMany({
    select: { id: true },
    orderBy: { code: "asc" },
  });

  const { offlineIds, onlineIds } = selectSimulatedOfflineCentreIds(
    centres.map((c) => c.id),
    offlineCount,
    seed
  );

  const now = new Date();
  await prisma.$transaction([
    prisma.centre.updateMany({
      where: { id: { in: [...onlineIds] } },
      data: {
        connectivityStatus: "ONLINE",
        connectivitySource: "SIMULATION",
        lastHeartbeat: null,
        connectivityUpdatedAt: now,
        offlineSince: null,
      },
    }),
    prisma.centre.updateMany({
      where: { id: { in: [...offlineIds] } },
      data: {
        connectivityStatus: "OFFLINE",
        connectivitySource: "SIMULATION",
        lastHeartbeat: null,
        connectivityUpdatedAt: now,
        offlineSince: now,
      },
    }),
  ]);

  return {
    seed,
    total: centres.length,
    online: onlineIds.size,
    offline: offlineIds.size,
  };
}

/**
 * Captures an examination-specific connectivity snapshot for all 500 centres,
 * preserving historical snapshots.
 */
export async function captureReleaseConnectivitySnapshot(
  examId: string,
  snapshotSeed?: string,
  timeoutSeconds = DEFAULT_OFFLINE_TIMEOUT_SECONDS
): Promise<{
  examId: string;
  snapshotAt: Date;
  total: number;
  online: number;
  offline: number;
  unknown: number;
}> {
  const centres = await prisma.centre.findMany({
    select: {
      id: true,
      connectivityStatus: true,
      connectivitySource: true,
      lastHeartbeat: true,
    },
    orderBy: { code: "asc" },
  });

  const now = new Date();
  let online = 0;
  let offline = 0;
  let unknown = 0;

  const rows = centres.map((c) => {
    const eff = deriveEffectiveConnectivityStatus(c, now, timeoutSeconds);
    if (eff === "ONLINE") online++;
    else if (eff === "OFFLINE") offline++;
    else unknown++;

    return {
      examId,
      centreId: c.id,
      connectivityStatus: eff,
      connectivitySource: c.connectivitySource,
      lastHeartbeat: c.lastHeartbeat,
      snapshotSeed: snapshotSeed ?? null,
      snapshotAt: now,
    };
  });

  for (let i = 0; i < rows.length; i += 100) {
    await prisma.examConnectivitySnapshot.createMany({
      data: rows.slice(i, i + 100),
    });
  }

  return {
    examId,
    snapshotAt: now,
    total: rows.length,
    online,
    offline,
    unknown,
  };
}
