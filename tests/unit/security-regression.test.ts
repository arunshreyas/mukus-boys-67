import assert from "node:assert/strict";
import test from "node:test";
import {
  canAccessCentre,
  canAccessQuestion,
  hasPermission,
  type ActorIdentity,
} from "@/lib/auth/permissions";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";
import { combineShares, splitSecret } from "@/services/crypto/shamir";
import {
  assertExamMutable,
  assertValidExamTransition,
} from "@/services/exams/lifecycle";
import { normalizeLeakText } from "@/services/investigation/leak-engine";
import { scoreAnswersDeterministic } from "@/services/evaluation/evaluator";

function makeActor(
  role: ActorIdentity["role"],
  overrides: Partial<ActorIdentity> = {}
): ActorIdentity {
  return {
    id: `${role.toLowerCase()}-1`,
    clerkId: `clerk_${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@test.local`,
    name: role,
    role,
    status: "ACTIVE",
    centreId: role === "CENTRE_OPERATOR" ? "ctr-1" : null,
    isSynthetic: false,
    identityLinked: true,
    ...overrides,
  };
}

test("strict RBAC isolation across all six roles", () => {
  assert.equal(hasPermission("STUDENT", "attempts:own"), true);
  assert.equal(hasPermission("STUDENT", "exams:configure"), false);
  assert.equal(hasPermission("STUDENT", "release:approve"), false);
  assert.equal(hasPermission("STUDENT", "questions:preview"), false);
  assert.equal(hasPermission("STUDENT", "investigations:manage"), false);

  assert.equal(hasPermission("INVESTIGATOR", "investigations:manage"), true);
  assert.equal(hasPermission("INVESTIGATOR", "exams:configure"), false);
  assert.equal(hasPermission("INVESTIGATOR", "release:approve"), false);
  assert.equal(hasPermission("INVESTIGATOR", "users:provision"), false);

  assert.equal(hasPermission("CENTRE_OPERATOR", "centres:read_own"), true);
  assert.equal(hasPermission("CENTRE_OPERATOR", "centres:read_all"), false);
  assert.equal(hasPermission("CENTRE_OPERATOR", "release:approve"), false);

  assert.equal(hasPermission("SETTER", "questions:manage_own"), true);
  assert.equal(hasPermission("SETTER", "exams:configure"), false);
  assert.equal(hasPermission("SETTER", "release:approve"), false);

  assert.equal(resolveRoleRedirectPath("STUDENT"), "/terminal");
  assert.equal(resolveRoleRedirectPath("INVESTIGATOR"), "/investigator");
});

test("object-level isolation prevents cross-centre access, retired ADMIN access, and frozen question edits", () => {
  const op1 = makeActor("CENTRE_OPERATOR", { centreId: "ctr-101" });
  const trustee = makeActor("TRUSTEE");
  const legacyAdmin = makeActor("ADMIN");
  const student = makeActor("STUDENT");

  assert.equal(canAccessCentre(op1, "ctr-101"), true);
  assert.equal(canAccessCentre(op1, "ctr-102"), false);
  assert.equal(canAccessCentre(trustee, "ctr-102"), true);
  assert.equal(canAccessCentre(legacyAdmin, "ctr-101"), false);
  assert.equal(canAccessCentre(student, "ctr-101"), false);

  const setter1 = makeActor("SETTER", { id: "setter-1" });
  const inv = makeActor("INVESTIGATOR");
  assert.equal(canAccessQuestion(setter1, "setter-1", { mutate: true, isFrozen: false }), true);
  assert.equal(canAccessQuestion(setter1, "setter-1", { mutate: true, isFrozen: true }), false);
  assert.equal(canAccessQuestion(setter1, "setter-2", { mutate: false }), false);
  assert.equal(canAccessQuestion(inv, "setter-1", { mutate: false }), true);
  assert.equal(canAccessQuestion(inv, "setter-1", { mutate: true }), false);
  assert.equal(canAccessQuestion(trustee, "setter-1", { mutate: false }), true);
  assert.equal(canAccessQuestion(trustee, "setter-1", { mutate: true }), false);
  assert.equal(canAccessQuestion(legacyAdmin, "setter-1", { mutate: false }), false);
  assert.equal(canAccessQuestion(student, "setter-1", { mutate: false }), false);
});

test("Shamir share combination rejects duplicate share indices", () => {
  const secret = Buffer.alloc(32, 0x42);
  const shares = splitSecret(secret, 5, 3);
  assert.throws(
    () => combineShares([shares[0], shares[0], shares[1]]),
    /Duplicate share index/
  );
  const recovered = combineShares([shares[0], shares[2], shares[4]]);
  assert.equal(recovered.equals(secret), true);
});

test("exam lifecycle prevents skipping stages and modifying frozen exams", () => {
  assert.throws(
    () => assertValidExamTransition("FROZEN", "RELEASED"),
    { code: "INVALID_EXAM_TRANSITION" }
  );
  assert.throws(
    () => assertValidExamTransition("VALIDATED", "DISTRIBUTED"),
    { code: "INVALID_EXAM_TRANSITION" }
  );
  assert.doesNotThrow(() => assertValidExamTransition("FROZEN", "ENCRYPTED"));
  assert.throws(() => assertExamMutable("FROZEN"), { code: "EXAM_IMMUTABLE" });
  assert.throws(() => assertExamMutable("RELEASED"), { code: "EXAM_IMMUTABLE" });
});

test("leak normalization preserves numbers, operators, and negation", () => {
  const a = normalizeLeakText("Which enzyme does NOT catalyze 2H2O -> 2H2 + O2?");
  const b = normalizeLeakText("Which enzyme does catalyze 2H2O -> 2H2 + O2?");
  assert.notEqual(a, b);
  assert.ok(a.includes("not"));
  assert.ok(a.includes("2h2o"));
});

test("deterministic evaluator ignores external marks and computes exact scores", () => {
  const scored = scoreAnswersDeterministic([
    { questionId: "q1", topicId: "BIO-01", correctOptionId: "A", selectedOption: "A" },
    { questionId: "q2", topicId: "BIO-01", correctOptionId: "B", selectedOption: "B" },
    { questionId: "q3", topicId: "BIO-02", correctOptionId: "C", selectedOption: "D" },
    { questionId: "q4", topicId: "BIO-02", correctOptionId: "A", selectedOption: null },
  ]);
  assert.equal(scored.score, 2);
  assert.equal(scored.maxScore, 4);
  assert.equal(scored.correctCount, 2);
  assert.equal(scored.incorrectCount, 1);
  assert.equal(scored.unansweredCount, 1);
  assert.equal(scored.percentage, 50);
});
