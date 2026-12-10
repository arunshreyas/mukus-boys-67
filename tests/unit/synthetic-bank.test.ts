import assert from "node:assert/strict";
import test from "node:test";
import { DeduplicationRegistry } from "@/services/ingestion/deduplicator";
import { generateSyntheticQuestionsForTopicDeficits } from "@/services/ingestion/synthetic-generator";
import { runPaperGenerationFeasibility } from "@/services/paper-generation/feasibility";

test("synthetic generator produces exact requested deficits with 4 distinct options, 1 correct answer, and SYNTHETIC_DEMO_ONLY provenance", () => {
  const dedup = new DeduplicationRegistry();
  const deficits = {
    "BIO-01": 10,
    "BIO-06": 10,
    "BIO-10": 15,
  };
  const items = generateSyntheticQuestionsForTopicDeficits(deficits, dedup, "test-seed");
  assert.equal(items.length, 35);

  const fps = new Set(items.map((i) => i.fingerprint));
  assert.equal(fps.size, 35);

  for (const item of items) {
    assert.equal(item.sourceRepo, "SYNTHETIC_DEMO_ONLY");
    assert.equal(item.difficultyProvenance, "SYNTHETIC_DEMO_ONLY");
    assert.equal(item.setterProvenance, "SYNTHETIC_DEMO_ONLY");
    assert.equal(item.publicOptions.length, 4);
    assert.ok(item.publicOptions.some((o) => o.id === item.correctOptionId));
    assert.equal(item.hasImages, false);
  }
});

test("paper generation feasibility generates 500 distinct 90-question papers satisfying 9/topic and <=6/setter", () => {
  const questions = Array.from({ length: 3000 }, (_, i) => ({
    id: `q-${i}`,
    topicId: `topic-${i % 10}`,
    setterId: `setter-${i % 40}`,
    difficulty: Number((((i % 300) / 300 - 0.5) * 3.0).toFixed(3)),
  }));

  const report = runPaperGenerationFeasibility(questions, 500);
  assert.equal(report.papersGenerated, 500);
  assert.equal(report.uniquePapersCount, 500);
  assert.equal(report.allTopicConstraintsMet, true);
  assert.equal(report.allSetterConstraintsMet, true);
});
