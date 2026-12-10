import assert from "node:assert/strict";
import test from "node:test";
import { canAccessCentre, type ActorIdentity } from "@/lib/auth/permissions";
import {
  DEFAULT_OFFLINE_TIMEOUT_SECONDS,
  deriveEffectiveConnectivityStatus,
  selectSimulatedOfflineCentreIds,
} from "@/services/centres/connectivity";

test("derives UNKNOWN when no heartbeat or simulation exists", () => {
  const status = deriveEffectiveConnectivityStatus({
    connectivityStatus: "UNKNOWN",
    connectivitySource: null,
    lastHeartbeat: null,
  });
  assert.equal(status, "UNKNOWN");
});

test("enforces heartbeat 90s timeout and supports reconnection", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const fresh = new Date(now.getTime() - 30_000); // 30s ago -> ONLINE
  const expired = new Date(now.getTime() - (DEFAULT_OFFLINE_TIMEOUT_SECONDS + 1) * 1000); // 91s ago -> OFFLINE

  assert.equal(
    deriveEffectiveConnectivityStatus(
      { connectivityStatus: "ONLINE", connectivitySource: "HEARTBEAT", lastHeartbeat: fresh },
      now
    ),
    "ONLINE"
  );
  assert.equal(
    deriveEffectiveConnectivityStatus(
      { connectivityStatus: "ONLINE", connectivitySource: "HEARTBEAT", lastHeartbeat: expired },
      now
    ),
    "OFFLINE"
  );

  // Reconnection with new heartbeat
  const reconnected = new Date(now.getTime() - 1_000);
  assert.equal(
    deriveEffectiveConnectivityStatus(
      { connectivityStatus: "ONLINE", connectivitySource: "HEARTBEAT", lastHeartbeat: reconnected },
      now
    ),
    "ONLINE"
  );
});

test("reproducible seeded simulation selects 100 unique offline and 400 online centres (not last 100)", () => {
  const ids = Array.from({ length: 500 }, (_, i) => `CTR-${String(i + 1).padStart(3, "0")}`);
  const run1 = selectSimulatedOfflineCentreIds(ids, 100, "seed-one");
  const run2 = selectSimulatedOfflineCentreIds(ids, 100, "seed-one");
  const runDiff = selectSimulatedOfflineCentreIds(ids, 100, "seed-two");

  assert.equal(run1.offlineIds.size, 100);
  assert.equal(run1.onlineIds.size, 400);
  assert.deepEqual([...run1.offlineIds].sort(), [...run2.offlineIds].sort());

  // Different seed produces a different offline set
  assert.notDeepEqual([...run1.offlineIds].sort(), [...runDiff.offlineIds].sort());

  // Not trivially the last 100
  const last100 = new Set(ids.slice(400));
  const overlapWithLast100 = [...run1.offlineIds].filter((id) => last100.has(id)).length;
  assert.ok(overlapWithLast100 < 100);
});

test("rejects cross-centre access for centre operators", () => {
  const op: ActorIdentity = {
    id: "op-1",
    clerkId: "clerk_op_1",
    email: "op@ghostpaper.local",
    name: "Op 1",
    role: "CENTRE_OPERATOR",
    status: "ACTIVE",
    centreId: "CTR-001",
    isSynthetic: true,
    identityLinked: true,
  };
  assert.equal(canAccessCentre(op, "CTR-001"), true);
  assert.equal(canAccessCentre(op, "CTR-002"), false);
});
