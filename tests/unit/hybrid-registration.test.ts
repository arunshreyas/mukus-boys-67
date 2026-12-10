import assert from "node:assert/strict";
import test from "node:test";
import { AuthError } from "@/lib/auth/auth-service";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import {
  hashInvitationToken,
  verifyInvitationAcceptanceEligibility,
} from "@/services/auth/invitations";

test("resolveRoleRedirectPath maps five operational roles server-side and retires ADMIN", () => {
  assert.equal(resolveRoleRedirectPath("ADMIN"), "/portal");
  assert.equal(resolveRoleRedirectPath("SETTER"), "/setter");
  assert.equal(resolveRoleRedirectPath("TRUSTEE"), "/trustee");
  assert.equal(resolveRoleRedirectPath("CENTRE_OPERATOR"), "/centre");
  assert.equal(resolveRoleRedirectPath("INVESTIGATOR"), "/investigator");
  assert.equal(resolveRoleRedirectPath("STUDENT"), "/terminal");
});

test("hashInvitationToken produces deterministic SHA-256 hex distinct from raw token", () => {
  const raw = "test-invite-token-abc123";
  const h1 = hashInvitationToken(raw);
  const h2 = hashInvitationToken(raw);
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
  assert.notEqual(h1, raw);
});

test("verifyInvitationAcceptanceEligibility enforces ownership, expiry, status, and intended role", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const validInv = {
    status: "PENDING",
    expiresAt: new Date(now.getTime() + 3600_000),
    invitedEmail: "trustee.01@ghostpaper.local",
    intendedRole: "TRUSTEE",
  };

  // Valid acceptance (case-insensitive email match)
  assert.doesNotThrow(() =>
    verifyInvitationAcceptanceEligibility({
      invitation: validInv,
      targetUserRole: "TRUSTEE",
      authenticatedEmail: "Trustee.01@ghostpaper.local",
      now,
    })
  );

  // Expired
  assert.throws(
    () =>
      verifyInvitationAcceptanceEligibility({
        invitation: { ...validInv, expiresAt: new Date(now.getTime() - 1000) },
        targetUserRole: "TRUSTEE",
        authenticatedEmail: "trustee.01@ghostpaper.local",
        now,
      }),
    (err: unknown) => err instanceof AuthError && err.code === "INVITATION_EXPIRED"
  );

  // Already accepted / revoked
  assert.throws(
    () =>
      verifyInvitationAcceptanceEligibility({
        invitation: { ...validInv, status: "ACCEPTED" },
        targetUserRole: "TRUSTEE",
        authenticatedEmail: "trustee.01@ghostpaper.local",
        now,
      }),
    (err: unknown) => err instanceof AuthError && err.code === "INVITATION_NOT_PENDING"
  );

  // Cross-account email mismatch
  assert.throws(
    () =>
      verifyInvitationAcceptanceEligibility({
        invitation: validInv,
        targetUserRole: "TRUSTEE",
        authenticatedEmail: "attacker@example.com",
        now,
      }),
    (err: unknown) => err instanceof AuthError && err.code === "INVITATION_EMAIL_MISMATCH"
  );

  // Role escalation / mismatch
  assert.throws(
    () =>
      verifyInvitationAcceptanceEligibility({
        invitation: validInv,
        targetUserRole: "ADMIN",
        authenticatedEmail: "trustee.01@ghostpaper.local",
        now,
      }),
    (err: unknown) => err instanceof AuthError && err.code === "INVITATION_ROLE_MISMATCH"
  );

  // Reject STUDENT target
  assert.throws(
    () =>
      verifyInvitationAcceptanceEligibility({
        invitation: { ...validInv, intendedRole: "STUDENT" },
        targetUserRole: "STUDENT",
        authenticatedEmail: "trustee.01@ghostpaper.local",
        now,
      }),
    (err: unknown) => err instanceof AuthError && err.code === "INVITATION_ROLE_MISMATCH"
  );
});
