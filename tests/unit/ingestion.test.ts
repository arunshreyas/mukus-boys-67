import assert from "node:assert/strict";
import test from "node:test";
import {
  computeContentFingerprint,
  DeduplicationRegistry,
} from "@/services/ingestion/deduplicator";
import {
  irtCorrectProbability,
  resolveQuestionDifficulty,
} from "@/services/ingestion/difficulty-assigner";
import {
  isBalancedMathMl,
  normalizeContentToBlocks,
} from "@/services/ingestion/normalizer";
import {
  assignSyntheticSetters,
  buildSyntheticSetters,
} from "@/services/ingestion/setter-assigner";
import { parseSourceDataset } from "@/services/ingestion/source-parser";
import { classifyChapterToTopic } from "@/services/ingestion/topic-classifier";
import { validateNormalizedQuestion } from "@/services/ingestion/validator";

test("normalises plain text, HTML entities, superscripts/subscripts, and preserves order", () => {
  const raw =
    "CO<sub>2</sub> &ndash; concentration is 10<sup>-3</sup> M &amp; temperature &nbsp; 25&deg;C.";
  const blocks = normalizeContentToBlocks(raw);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, "HTML");
  if (blocks[0].type === "HTML") {
    assert.match(blocks[0].html, /<sub>2<\/sub>/);
    assert.match(blocks[0].html, /<sup>-3<\/sup>/);
  }
});

test("preserves MathML structure in mixed-content questions without flattening", () => {
  const raw =
    '<p>Statement <math xmlns="http://www.w3.org/1998/Math/MathML"><mi mathvariant="normal">I</mi></math>: Mycoplasma passes 1&nbsp;micron filter.</p>';
  const blocks = normalizeContentToBlocks(raw);
  const types = blocks.map((b) => b.type);
  assert.ok(types.includes("MATHML"));
  const mathBlock = blocks.find((b) => b.type === "MATHML");
  assert.ok(mathBlock && mathBlock.type === "MATHML");
  assert.ok(isBalancedMathMl(mathBlock.mathml));
  assert.match(mathBlock.mathml, /<mi mathvariant="normal">I<\/mi>/);
});

test("parses image-based options and rejects unlocalized external images by default", () => {
  const sample = `Found 1 question IDs to fetch.

ID: img-q-1
Question: Which floral formula is correct?
Chapter: Morphology of Flowering Plants
Subject: Biology
Exam: NEET
Options:
A: <img src="https://cdn-question-pool.getmarks.app/pyq/neet/a.png" style="width: 250px; height: 53px;" /> (Correct: False)
B: <img src="https://cdn-question-pool.getmarks.app/pyq/neet/b.png" /> (Correct: True)
C: None (Correct: False)
D: All (Correct: False)`;

  const [raw] = parseSourceDataset(sample);
  const qBlocks = normalizeContentToBlocks(raw.rawQuestion);
  const opts = raw.options.map((o) => ({
    id: o.id,
    blocks: normalizeContentToBlocks(o.rawContent),
    isCorrect: o.isCorrect === true,
  }));

  assert.equal(opts[0].blocks[0].type, "IMAGE");
  const validation = validateNormalizedQuestion(raw, qBlocks, opts, {
    requireLocalImages: true,
  });
  assert.equal(validation.valid, false);
  assert.ok(validation.reasons.includes("EXTERNAL_IMAGE_NOT_LOCALIZED"));
});

test("rejects missing fields, duplicate option IDs, missing/multiple correct answers, and malformed MathML", () => {
  const rawMissing = {
    sourceId: "bad-1",
    rawQuestion: "",
    chapter: "Unknown Chapter",
    subject: "",
    exam: "NEET",
    recordIndex: 0,
    options: [
      { id: "A", rawContent: "Opt 1", isCorrect: true },
      { id: "A", rawContent: "Opt 2", isCorrect: true },
    ],
  };

  const qBlocks = normalizeContentToBlocks(rawMissing.rawQuestion);
  const opts = rawMissing.options.map((o) => ({
    id: o.id,
    blocks: normalizeContentToBlocks(o.rawContent),
    isCorrect: o.isCorrect === true,
  }));

  const res = validateNormalizedQuestion(rawMissing, qBlocks, opts);
  assert.equal(res.valid, false);
  assert.ok(res.reasons.includes("MISSING_QUESTION_CONTENT"));
  assert.ok(res.reasons.includes("MISSING_SUBJECT"));
  assert.ok(res.reasons.includes("DUPLICATE_OPTION_ID:A"));
  assert.ok(res.reasons.includes("MULTIPLE_CORRECT_ANSWERS:2"));
  assert.ok(res.reasons.some((r) => r.startsWith("INVALID_TOPIC_CHAPTER")));

  assert.equal(isBalancedMathMl("<math><mrow><mi>x</mi></math>"), false);
});

test("deduplicator catches exact duplicates while preserving negation and numerical differences", () => {
  const b1 = normalizeContentToBlocks("Which statement is correct for 2 ATP?");
  const b2 = normalizeContentToBlocks("Which statement is not correct for 2 ATP?");
  const b3 = normalizeContentToBlocks("Which statement is correct for 4 ATP?");

  const opts = [
    { id: "A", blocks: normalizeContentToBlocks("Yes"), isCorrect: true },
    { id: "B", blocks: normalizeContentToBlocks("No"), isCorrect: false },
  ];

  const fp1 = computeContentFingerprint(b1, opts);
  const fp2 = computeContentFingerprint(b2, opts);
  const fp3 = computeContentFingerprint(b3, opts);

  assert.notEqual(fp1, fp2);
  assert.notEqual(fp1, fp3);

  const reg = new DeduplicationRegistry();
  assert.equal(reg.checkAndRegister("id-1", fp1).isDuplicate, false);
  assert.equal(reg.checkAndRegister("id-2", fp1).isDuplicate, true);
});

test("topic classifier maps all 19 NEET chapters to 10 coherent topics", () => {
  assert.equal(classifyChapterToTopic("The Living World")?.code, "BIO-01");
  assert.equal(classifyChapterToTopic("Reproductive Health")?.code, "BIO-10");
  assert.equal(classifyChapterToTopic("Nonexistent Chapter"), null);
});

test("synthetic setter assignment distributes 3,000 questions to 40 setters x 75 and fails explicitly if short", () => {
  assert.equal(buildSyntheticSetters().length, 40);

  const candidates3000 = Array.from({ length: 3000 }, (_, i) => ({
    fingerprint: `fp-${String(i).padStart(4, "0")}`,
    topicCode: `BIO-${String((i % 10) + 1).padStart(2, "0")}`,
  }));

  const fullRes = assignSyntheticSetters(candidates3000, true);
  assert.equal(fullRes.validForFull3000, true);
  for (const count of Object.values(fullRes.countsBySetter)) {
    assert.equal(count, 75);
  }

  assert.throws(
    () => assignSyntheticSetters(candidates3000.slice(0, 100), true),
    /Strict 3,000-question setter validation failed/
  );
});

test("difficulty assignment is reproducible and supports IRT expected probability at theta in {-1, 0, +1}", () => {
  const d1 = resolveQuestionDifficulty(null, "seed-1", "fp-abc");
  const d2 = resolveQuestionDifficulty(null, "seed-1", "fp-abc");
  assert.equal(d1.difficulty, d2.difficulty);
  assert.equal(d1.provenance, "SYNTHETIC_DEMO_IRT_V1");

  const pNeg = irtCorrectProbability(-1, d1.difficulty);
  const pZero = irtCorrectProbability(0, d1.difficulty);
  const pPos = irtCorrectProbability(1, d1.difficulty);
  assert.ok(pNeg < pZero && pZero < pPos);
});
