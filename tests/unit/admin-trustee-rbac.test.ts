import assert from "node:assert/strict";
import test from "node:test";
import { hasPermission } from "@/lib/auth/permissions";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";

test("ADMIN and TRUSTEE maintain strict role permission separation", () => {
  assert.equal(hasPermission("ADMIN", "exams:configure"), true);
  assert.equal(hasPermission("ADMIN", "users:read"), true);
  assert.equal(hasPermission("ADMIN", "release:approve"), false);

  assert.equal(hasPermission("TRUSTEE", "release:approve"), true);
  assert.equal(hasPermission("TRUSTEE", "exams:configure"), false);
  assert.equal(hasPermission("TRUSTEE", "users:read"), false);
  assert.equal(hasPermission("TRUSTEE", "questions:preview"), false);
  assert.equal(hasPermission("TRUSTEE", "questions:list_meta"), false);
});

test("resolveRoleRedirectPath directs TRUSTEE to /trustee and ADMIN to /admin", () => {
  assert.equal(resolveRoleRedirectPath("TRUSTEE"), "/trustee");
  assert.equal(resolveRoleRedirectPath("ADMIN"), "/admin");
  assert.equal(resolveRoleRedirectPath("CENTRE_OPERATOR"), "/centre");
  assert.equal(resolveRoleRedirectPath("INVESTIGATOR"), "/investigator");
  assert.equal(resolveRoleRedirectPath("SETTER"), "/setter");
});
