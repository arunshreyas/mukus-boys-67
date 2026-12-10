import assert from "node:assert/strict";
import test from "node:test";
import { assertActiveIdentity, AuthError } from "@/lib/auth/auth-service";
import {
  canAccessCentre,
  canAccessQuestion,
  hasPermission,
  type ActorIdentity,
} from "@/lib/auth/permissions";

function makeActor(overrides: Partial<ActorIdentity> = {}): ActorIdentity {
  return {
    id: "user-1",
    clerkId: "clerk_user_1",
    email: "user@ghostpaper.local",
    name: "Test User",
    role: "TRUSTEE",
    status: "ACTIVE",
    centreId: null,
    isSynthetic: false,
    identityLinked: true,
    ...overrides,
  };
}

test("rejects unauthenticated and unprovisioned Clerk identities", () => {
  assert.throws(
    () => assertActiveIdentity(null, null),
    (err: unknown) => err instanceof AuthError && err.status === 401 && err.code === "UNAUTHENTICATED"
  );

  assert.throws(
    () => assertActiveIdentity(null, "clerk_unprovisioned"),
    (err: unknown) => err instanceof AuthError && err.status === 403 && err.code === "USER_NOT_PROVISIONED"
  );
});

test("rejects suspended, disabled, pending, unlinked synthetic, and retired ADMIN identities", () => {
  assert.throws(
    () => assertActiveIdentity(makeActor({ status: "SUSPENDED" }), "clerk_1"),
    (err: unknown) => err instanceof AuthError && err.code === "ACCOUNT_SUSPENDED"
  );
  assert.throws(
    () => assertActiveIdentity(makeActor({ status: "DISABLED" }), "clerk_1"),
    (err: unknown) => err instanceof AuthError && err.code === "ACCOUNT_DISABLED"
  );
  assert.throws(
    () => assertActiveIdentity(makeActor({ status: "PENDING" }), "clerk_1"),
    (err: unknown) => err instanceof AuthError && err.code === "ACCOUNT_PENDING"
  );
  assert.throws(
    () =>
      assertActiveIdentity(
        makeActor({ isSynthetic: true, identityLinked: false, clerkId: null }),
        "clerk_1"
      ),
    (err: unknown) => err instanceof AuthError && err.code === "UNLINKED_SYNTHETIC_IDENTITY"
  );
  assert.throws(
    () => assertActiveIdentity(makeActor({ role: "ADMIN" }), "clerk_1"),
    (err: unknown) => err instanceof AuthError && err.status === 403 && err.code === "LEGACY_ADMIN_RETIRED"
  );

  const valid = assertActiveIdentity(makeActor(), "clerk_user_1");
  assert.equal(valid.id, "user-1");
});

test("enforces 5-role deny-by-default RBAC permissions and retires ADMIN", () => {
  assert.equal(hasPermission("ADMIN", "users:provision"), false);
  assert.equal(hasPermission("ADMIN", "exams:configure"), false);
  assert.equal(hasPermission("ADMIN", "release:approve"), false);
  assert.equal(hasPermission("TRUSTEE", "exams:configure"), true);
  assert.equal(hasPermission("TRUSTEE", "users:provision"), true);
  assert.equal(hasPermission("TRUSTEE", "release:approve"), true);
  assert.equal(hasPermission("STUDENT", "users:provision"), false);
  assert.equal(hasPermission("CENTRE_OPERATOR", "centres:read_own"), true);
  assert.equal(hasPermission("CENTRE_OPERATOR", "centres:read_all"), false);
  assert.equal(hasPermission("INVESTIGATOR", "investigations:manage"), true);
  assert.equal(hasPermission("INVESTIGATOR", "users:manage_status"), false);
});

test("blocks cross-centre and cross-setter access attempts", () => {
  const op1 = makeActor({
    id: "op-1",
    role: "CENTRE_OPERATOR",
    centreId: "centre-001",
  });
  assert.equal(canAccessCentre(op1, "centre-001"), true);
  assert.equal(canAccessCentre(op1, "centre-002"), false);

  const setter1 = makeActor({ id: "setter-1", role: "SETTER" });
  assert.equal(canAccessQuestion(setter1, "setter-1", { mutate: true, isFrozen: false }), true);
  assert.equal(canAccessQuestion(setter1, "setter-1", { mutate: true, isFrozen: true }), false);
  assert.equal(canAccessQuestion(setter1, "setter-2", { mutate: false }), false);
});
