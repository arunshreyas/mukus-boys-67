import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { computeAuditEntryHash } from "@/lib/audit/audit-log";
import { assertValidExamTransition, LifecycleError } from "@/services/exams/lifecycle";
import { computeDefaultScheduleTargets } from "@/services/scheduler/generation-scheduler";

test("computeDefaultScheduleTargets sets generation 3h and distribution 30m before release", () => {
  const release = new Date("2026-12-20T09:00:00Z");
  const targets = computeDefaultScheduleTargets(release);
  assert.equal(targets.generationStartAt.toISOString(), "2026-12-20T06:00:00.000Z");
  assert.equal(targets.distributionDeadline.toISOString(), "2026-12-20T08:30:00.000Z");
});

test("lifecycle enforces Phase 3 order (FROZEN -> ENCRYPTED -> DISTRIBUTED -> RELEASED)", () => {
  assert.doesNotThrow(() => assertValidExamTransition("FROZEN", "ENCRYPTED"));
  assert.doesNotThrow(() => assertValidExamTransition("ENCRYPTED", "DISTRIBUTED"));
  assert.doesNotThrow(() => assertValidExamTransition("DISTRIBUTED", "RELEASED"));
  for (const state of ["DISTRIBUTED", "RELEASED", "IN_PROGRESS"] as const) {
    assert.throws(
      () => assertValidExamTransition("FROZEN", state),
      (err: unknown) => err instanceof LifecycleError && err.code === "INVALID_EXAM_TRANSITION"
    );
  }
});

test("Ed25519 commitment signature rejects tampered manifest hash", () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const manifest = JSON.stringify({ examId: "ex-1", papers: [{ id: "p1", hash: "abc" }] });
  const hash = crypto.createHash("sha256").update(manifest).digest("hex");
  const sig = crypto.sign(null, Buffer.from(hash, "hex"), privateKey);

  assert.equal(crypto.verify(null, Buffer.from(hash, "hex"), publicKey, sig), true);

  const tampered = JSON.stringify({ examId: "ex-1", papers: [{ id: "p1", hash: "xyz" }] });
  const tamperedHash = crypto.createHash("sha256").update(tampered).digest("hex");
  assert.equal(crypto.verify(null, Buffer.from(tamperedHash, "hex"), publicKey, sig), false);
});

test("computeAuditEntryHash detects row modification", () => {
  const base = {
    requestId: "req-1",
    actorId: "admin-1",
    actorRole: "ADMIN",
    action: "EXAM_FREEZE",
    resourceType: "Exam",
    resourceId: "ex-1",
    outcome: "ALLOWED",
    reasonCode: null,
    timestampIso: "2026-12-10T12:00:00.000Z",
    previousHash: "GENESIS",
  };
  const h1 = computeAuditEntryHash(base);
  const h2 = computeAuditEntryHash({ ...base, outcome: "DENIED" });
  assert.notEqual(h1, h2);
});
