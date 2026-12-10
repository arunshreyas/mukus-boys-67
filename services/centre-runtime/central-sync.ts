import type { LocalCentreRuntimeEngine } from "@/services/centre-runtime/local-lan-server";

export function createCentreCentralClient(baseUrl: string, token: string) {
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" &&
      !(base.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname))) {
    throw new Error("Central runtime requests require HTTPS outside loopback");
  }
  return async (pathname: string, body?: unknown) => {
    const authorization: Record<string, string> = /^[a-f0-9]{64}$/.test(token)
      ? { "x-centre-runtime-token": token }
      : { Authorization: `Bearer ${token}` };
    const res = await fetch(new URL(pathname, base), {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...authorization,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
    if (!res.ok) throw new Error(`Central runtime request to ${pathname} failed (${res.status})`);
    return res.json();
  };
}

export function createCentreSyncTick(params: {
  engine: LocalCentreRuntimeEngine;
  request: ReturnType<typeof createCentreCentralClient>;
  centrePrivateKeyPem: string;
  centreId: string;
  examId: string;
  releaseTimeIso: string;
  packageId: string;
}) {
  const { engine, request } = params;
  const exam = encodeURIComponent(params.examId);
  const api = "/api/v1";
  let acknowledged = false;
  let releaseReported = false;
  let lastHeartbeat = 0;

  return async () => {
    if (Date.now() - lastHeartbeat >= 30_000) {
      const heartbeat = await request(`${api}/centres/heartbeat`, {});
      if (heartbeat.id !== params.centreId) throw new Error("Runtime credential belongs to a different centre");
      lastHeartbeat = Date.now();
    }
    if (!acknowledged) {
      await request(`${api}/centres/me/package/${exam}/acknowledge`, {
        verified: true,
        packageId: params.packageId,
      });
      acknowledged = true;
    }

    let health = engine.getHealth();
    if (!health.unlocked && Date.parse(health.serverTimeIso) >= Date.parse(params.releaseTimeIso) &&
      Date.parse(health.serverTimeIso) < Date.parse(health.endTimeIso)) {
      const readiness = await request(`${api}/centres/me/release-readiness/${exam}`);
      if (readiness.ready) {
        const { release } = await request(`${api}/exams/${exam}/release`, { channel: "ONLINE_API" });
        engine.unlockWithReleasePayload({
          compactPayload: release.compactPayload,
          centrePrivateKeyPem: params.centrePrivateKeyPem,
          channel: "ONLINE_API",
        });
        health = engine.getHealth();
      }
    }
    if (!releaseReported && health.releaseChannel === "ONLINE_API" && health.unlocked) {
      await request(`${api}/centres/me/release-receipt/${exam}`, {
        packageId: params.packageId,
        channel: health.releaseChannel,
        verifiedOffline: false,
      });
      releaseReported = true;
    }

    const batch = engine.prepareAutomaticSync();
    if (batch) {
      const receipt = await request(`${api}/centres/me/exams/${exam}/sync`, batch);
      if (receipt.batchId !== batch.batchId || !["VALIDATED", "CONFLICT_FLAGGED"].includes(receipt.status)) {
        throw new Error("Invalid synchronisation receipt");
      }
      engine.recordSyncReceipt(receipt.batchId, receipt.status);
    }
  };
}
