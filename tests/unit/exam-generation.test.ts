import assert from "node:assert/strict";
import test from "node:test";
import {
  assertExamMutable,
  assertValidExamTransition,
  LifecycleError,
} from "@/services/exams/lifecycle";
import {
  computePaperExpectedScores,
  evaluateBatchFairness,
  expectedProbability,
} from "@/services/fairness/irt-model";
import {
  computeCanonicalQuestionSetHash,
  generateAndOptimisePapers,
} from "@/services/paper-generation/generator";

test("IRT expectedProbability is numerically stable and matches logistic formula", () => {
  assert.equal(expectedProbability(0, 0), 0.5);
  assert.ok(Math.abs(expectedProbability(1, 0) - 1 / (1 + Math.exp(-1))) < 1e-12);
  assert.ok(Math.abs(expectedProbability(-1, 0) - 1 / (1 + Math.exp(1))) < 1e-12);
  assert.ok(expectedProbability(100, -100) <= 1);
  assert.ok(expectedProbability(-100, 100) >= 0);
});

test("evaluateBatchFairness does not round failing spread into passing", () => {
  const res = evaluateBatchFairness(
    [
      { negOne: 25.0, zero: 45.0, posOne: 65.0 },
      { negOne: 25.50001, zero: 45.2, posOne: 65.2 },
    ],
    0.5
  );
  assert.equal(res.passed, false);
  assert.equal(res.metrics[0].passed, false);
  assert.ok(res.metrics[0].scoreSpread > 0.5);
});

test("computeCanonicalQuestionSetHash is invariant to question ordering", () => {
  const h1 = computeCanonicalQuestionSetHash(["q1", "q2", "q3"]);
  const h2 = computeCanonicalQuestionSetHash(["q3", "q1", "q2"]);
  assert.equal(h1, h2);
});

test("exam lifecycle rejects invalid transitions, disabled release transitions, and frozen edits", () => {
  assert.doesNotThrow(() => assertValidExamTransition("DRAFT", "GENERATING"));
  assert.doesNotThrow(() => assertValidExamTransition("VALIDATED", "FROZEN"));

  assert.throws(
    () => assertValidExamTransition("FROZEN", "DISTRIBUTED"),
    (err: unknown) => err instanceof LifecycleError && err.code === "SECURITY_SUBSYSTEM_UNAVAILABLE"
  );
  assert.throws(
    () => assertValidExamTransition("DRAFT", "FROZEN"),
    (err: unknown) => err instanceof LifecycleError && err.code === "INVALID_EXAM_TRANSITION"
  );
  assert.throws(
    () => assertExamMutable("FROZEN"),
    (err: unknown) => err instanceof LifecycleError && err.code === "EXAM_IMMUTABLE"
  );
});

test("full-scale 500-paper generation satisfies all constraints and spread <= 0.5 across multiple seeds", () => {
  const questions = Array.from({ length: 3000 }, (_, i) => ({
    id: `q-${i}`,
    version: 1,
    topicId: `topic-${i % 10}`,
    setterId: `setter-${i % 40}`,
    difficulty: Number((((((i * 37) % 300) / 300) - 0.5) * 3.0).toFixed(3)),
  }));
  const centreIds = Array.from({ length: 500 }, (_, i) => `centre-${i}`);

  for (const seed of ["seed-alpha", "seed-beta"]) {
    const res = generateAndOptimisePapers({
      questions,
      centreIds,
      seed,
    });

    assert.equal(res.papers.length, 500);
    assert.equal(res.fairness.passed, true);
    assert.ok(res.fairness.maxSpreadAcrossAbilities <= 0.5);

    const hashes = new Set(res.papers.map((p) => p.questionSetHash));
    assert.equal(hashes.size, 500);

    for (const p of res.papers) {
      assert.equal(p.questionIds.length, 90);
      assert.equal(new Set(p.questionIds).size, 90);
      const recomputed = computePaperExpectedScores(
        p.questionIds.map((id) => questions[Number(id.split("-")[1])].difficulty)
      );
      assert.ok(Math.abs(recomputed.zero - p.expectedScores.zero) < 1e-9);
    }

    console.log(
      `[Test:${seed}] runtime=${res.runtimeMs}ms iterations=${res.optimisationIterations} maxSpread=${res.fairness.maxSpreadAcrossAbilities.toFixed(4)}`
    );
  }
});
