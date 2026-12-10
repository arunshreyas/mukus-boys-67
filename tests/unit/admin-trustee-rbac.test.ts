import assert from "node:assert/strict";
import test from "node:test";
import { assertActiveIdentity, AuthError } from "@/lib/auth/auth-service";
import { hasPermission } from "@/lib/auth/permissions";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";

test("TRUSTEE holds consolidated examination governance + release vote while legacy ADMIN has zero permissions", () => {
  assert.equal(hasPermission("TRUSTEE", "exams:configure"), true);
  assert.equal(hasPermission("TRUSTEE", "users:read"), true);
  assert.equal(hasPermission("TRUSTEE", "users:provision"), true);
  assert.equal(hasPermission("TRUSTEE", "centres:read_all"), true);
  assert.equal(hasPermission("TRUSTEE", "questions:list_meta"), true);
  assert.equal(hasPermission("TRUSTEE", "release:approve"), true);
  assert.equal(hasPermission("TRUSTEE", "questions:manage_own"), false);

  assert.equal(hasPermission("ADMIN", "exams:configure"), false);
  assert.equal(hasPermission("ADMIN", "users:read"), false);
  assert.equal(hasPermission("ADMIN", "release:approve"), false);

  assert.throws(
    () =>
      assertActiveIdentity(
        {
          id: "legacy-admin",
          clerkId: "clerk_legacy_admin",
          email: "admin@ghostpaper.local",
          name: "Legacy Admin",
          role: "ADMIN",
          status: "ACTIVE",
          centreId: null,
          isSynthetic: false,
          identityLinked: true,
        },
        "clerk_legacy_admin"
      ),
    (err: unknown) => err instanceof AuthError && err.code === "LEGACY_ADMIN_RETIRED"
  );
});

test("resolveRoleRedirectPath maps five operational roles and retires ADMIN to /portal", () => {
  assert.equal(resolveRoleRedirectPath("TRUSTEE"), "/trustee");
  assert.equal(resolveRoleRedirectPath("ADMIN"), "/portal");
  assert.equal(resolveRoleRedirectPath("CENTRE_OPERATOR"), "/centre");
  assert.equal(resolveRoleRedirectPath("INVESTIGATOR"), "/investigator");
  assert.equal(resolveRoleRedirectPath("SETTER"), "/setter");
  assert.equal(resolveRoleRedirectPath("STUDENT"), "/terminal");
});
