import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db/prisma";
import {
  decryptAnswerKey,
  decryptQuestionContent,
} from "@/services/crypto/question-cipher";
import {
  hasUnsafeHtmlConstructs,
  isBalancedMathMl,
} from "@/services/ingestion/normalizer";
import type { EncryptedEnvelope } from "@/services/ingestion/types";
import { runPaperGenerationFeasibility } from "@/services/paper-generation/feasibility";

interface CheckResult {
  id: number;
  name: string;
  passed: boolean;
  details: string;
}

async function main() {
  const writeDoc = process.argv.includes("--write-doc");
  const withFeasibility = process.argv.includes("--with-feasibility");

  const topics = await prisma.topic.findMany({ orderBy: { code: "asc" } });
  const setters = await prisma.user.findMany({
    where: { role: "SETTER" },
    orderBy: { email: "asc" },
  });
  const batches = await prisma.importBatch.findMany({ select: { id: true } });
  const questions = await prisma.question.findMany({
    where: { validationStatus: { in: ["VALID", "FROZEN"] } },
    select: {
      id: true,
      sourceId: true,
      sourceRepo: true,
      originalExam: true,
      topicId: true,
      setterId: true,
      importBatchId: true,
      difficulty: true,
      difficultyProvenance: true,
      setterProvenance: true,
      contentFingerprint: true,
      contentFormats: true,
      version: true,
      encryptedContent: true,
      encryptedAnswerKey: true,
    },
  });

  const topicById = new Map(topics.map((t) => [t.id, t]));
  const setterById = new Map(setters.map((s) => [s.id, s]));
  const batchIds = new Set(batches.map((b) => b.id));

  // Counters & diagnostics
  const topicCounts = new Map<string, number>();
  const setterCounts = new Map<string, number>();
  const setterTopicCounts = new Map<string, number>(); // `${setterId}:${topicId}`
  const topicDifficulties = new Map<string, number[]>();
  const fpSet = new Set<string>();
  const idSet = new Set<string>();

  let duplicateFpCount = 0;
  let duplicateIdCount = 0;
  let invalidFkCount = 0;
  let invalidDifficultyCount = 0;
  let missingContentCount = 0;
  let invalidAnswerKeyCount = 0;
  let invalidOptionsCount = 0;
  let malformedMarkupCount = 0;
  let unresolvedAssetCount = 0;
  let invalidProvenanceCount = 0;
  let leakedAnswerInContentCount = 0;

  let neetCount = 0;
  let syntheticCount = 0;

  for (const q of questions) {
    if (idSet.has(q.id)) duplicateIdCount++;
    idSet.add(q.id);

    if (fpSet.has(q.contentFingerprint)) duplicateFpCount++;
    fpSet.add(q.contentFingerprint);

    if (!topicById.has(q.topicId) || !setterById.has(q.setterId) || !batchIds.has(q.importBatchId)) {
      invalidFkCount++;
    }

    topicCounts.set(q.topicId, (topicCounts.get(q.topicId) ?? 0) + 1);
    setterCounts.set(q.setterId, (setterCounts.get(q.setterId) ?? 0) + 1);
    const stKey = `${q.setterId}:${q.topicId}`;
    setterTopicCounts.set(stKey, (setterTopicCounts.get(stKey) ?? 0) + 1);

    if (!Number.isFinite(q.difficulty) || q.difficulty < -5 || q.difficulty > 5) {
      invalidDifficultyCount++;
    } else {
      const arr = topicDifficulties.get(q.topicId) ?? [];
      arr.push(q.difficulty);
      topicDifficulties.set(q.topicId, arr);
    }

    // Provenance check
    if (q.sourceRepo === "https://github.com/crystalcoderz/NEETPYQ") {
      neetCount++;
    } else if (
      q.sourceRepo === "SYNTHETIC_DEMO_ONLY" &&
      q.difficultyProvenance === "SYNTHETIC_DEMO_ONLY" &&
      q.setterProvenance === "SYNTHETIC_DEMO_ONLY"
    ) {
      syntheticCount++;
    } else {
      invalidProvenanceCount++;
    }

    // Decrypt & inspect content + answer key isolation
    try {
      const envContent = q.encryptedContent as unknown as EncryptedEnvelope;
      const envKey = q.encryptedAnswerKey as unknown as EncryptedEnvelope;
      if (envContent.alg !== "AES-256-GCM" || envKey.alg !== "AES-256-GCM") {
        leakedAnswerInContentCount++;
      }

      const content = decryptQuestionContent(envContent, q.contentFingerprint, q.version);
      const ans = decryptAnswerKey(envKey, q.contentFingerprint, q.version);

      if (!content.blocks || content.blocks.length === 0) {
        missingContentCount++;
      }

      // Ensure no correctness flag leaked into encryptedContent
      if ("correctOptionId" in content) {
        leakedAnswerInContentCount++;
      }
      for (const opt of content.options) {
        if ("isCorrect" in opt) {
          leakedAnswerInContentCount++;
        }
      }

      // Options check: 4 distinct IDs & distinct serialized blocks
      if (!content.options || content.options.length !== 4) {
        invalidOptionsCount++;
      } else {
        const optIds = new Set(content.options.map((o) => o.id));
        const optBodies = new Set(content.options.map((o) => JSON.stringify(o.blocks)));
        if (optIds.size !== 4 || optBodies.size !== 4) {
          invalidOptionsCount++;
        }
      }

      // Answer key check: exactly 1 matching option
      const matchingOpts = content.options.filter((o) => o.id === ans.correctOptionId);
      if (matchingOpts.length !== 1) {
        invalidAnswerKeyCount++;
      }

      // Markup, MathML & asset check
      const allBlocks = [
        ...content.blocks,
        ...content.options.flatMap((o) => o.blocks),
      ];
      for (const b of allBlocks) {
        if (b.type === "HTML" && hasUnsafeHtmlConstructs(b.html)) {
          malformedMarkupCount++;
        } else if (b.type === "MATHML" && !isBalancedMathMl(b.mathml)) {
          malformedMarkupCount++;
        } else if (b.type === "IMAGE" && !b.src.startsWith("asset://")) {
          unresolvedAssetCount++;
        } else if (!["TEXT", "HTML", "MATHML", "IMAGE"].includes(b.type)) {
          malformedMarkupCount++;
        }
      }
    } catch {
      invalidAnswerKeyCount++;
    }
  }

  // Topic-by-setter matrix check (expected 7 or 8 per cell)
  const outOfRangeCells: Array<{ setter: string; topic: string; count: number }> = [];
  for (const s of setters) {
    for (const t of topics) {
      const cnt = setterTopicCounts.get(`${s.id}:${t.id}`) ?? 0;
      if (cnt < 7 || cnt > 8) {
        outOfRangeCells.push({ setter: s.email ?? s.id, topic: t.code, count: cnt });
      }
    }
  }

  // Topic difficulty stats
  const topicDiffStats = topics.map((t) => {
    const vals = topicDifficulties.get(t.id) ?? [];
    const n = vals.length || 1;
    const min = vals.length ? Math.min(...vals) : 0;
    const max = vals.length ? Math.max(...vals) : 0;
    const mean = vals.reduce((a, b) => a + b, 0) / n;
    const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
    const stdDev = Math.sqrt(variance);
    return {
      code: t.code,
      name: t.name,
      count: vals.length,
      min: Number(min.toFixed(3)),
      max: Number(max.toFixed(3)),
      mean: Number(mean.toFixed(3)),
      stdDev: Number(stdDev.toFixed(3)),
    };
  });

  const meanSpreadAcrossTopics =
    Math.max(...topicDiffStats.map((s) => s.mean)) -
    Math.min(...topicDiffStats.map((s) => s.mean));

  // Preliminary 500-paper feasibility (only when --with-feasibility is passed)
  const feasibility = withFeasibility
    ? runPaperGenerationFeasibility(
        questions.map((q) => ({
          id: q.id,
          topicId: q.topicId,
          setterId: q.setterId,
          difficulty: q.difficulty,
        })),
        500
      )
    : null;

  const topicsNot300 = topics.filter((t) => (topicCounts.get(t.id) ?? 0) !== 300);
  const settersNot75 = setters.filter((s) => (setterCounts.get(s.id) ?? 0) !== 75);

  const checks: CheckResult[] = [
    {
      id: 1,
      name: "Exactly 3,000 active unique questions",
      passed: questions.length === 3000,
      details: `actual=${questions.length}`,
    },
    {
      id: 2,
      name: "Exactly 10 active examination topics",
      passed: topics.length === 10,
      details: `actual=${topics.length}`,
    },
    {
      id: 3,
      name: "Exactly 300 questions per topic",
      passed: topicsNot300.length === 0,
      details:
        topicsNot300.length === 0
          ? "All 10 topics have 300 questions"
          : `Failing topics: ${topicsNot300.map((t) => `${t.code}=${topicCounts.get(t.id) ?? 0}`).join(", ")}`,
    },
    {
      id: 4,
      name: "Exactly 40 synthetic setters",
      passed: setters.length === 40,
      details: `actual=${setters.length}`,
    },
    {
      id: 5,
      name: "Exactly 75 questions per setter",
      passed: settersNot75.length === 0,
      details:
        settersNot75.length === 0
          ? "All 40 setters have 75 questions"
          : `Failing setters: ${settersNot75.length}`,
    },
    {
      id: 6,
      name: "Balanced setter contributions (7 or 8 per topic)",
      passed: outOfRangeCells.length === 0,
      details:
        outOfRangeCells.length === 0
          ? "All 400 setter-topic cells are 7 or 8"
          : `${outOfRangeCells.length}/400 cells outside [7,8] (e.g. ${outOfRangeCells
              .slice(0, 5)
              .map((c) => `${c.setter}/${c.topic}=${c.count}`)
              .join(", ")})`,
    },
    {
      id: 7,
      name: "Balanced difficulty distributions across topics",
      passed: meanSpreadAcrossTopics <= 0.25,
      details: `Topic mean difficulty spread=${meanSpreadAcrossTopics.toFixed(3)}`,
    },
    {
      id: 8,
      name: "Valid numerical difficulty parameters",
      passed: invalidDifficultyCount === 0,
      details: `invalid=${invalidDifficultyCount}`,
    },
    {
      id: 9,
      name: "Exactly one correct answer per question",
      passed: invalidAnswerKeyCount === 0,
      details: `invalid=${invalidAnswerKeyCount}`,
    },
    {
      id: 10,
      name: "Valid and distinct options (4 per question)",
      passed: invalidOptionsCount === 0,
      details: `invalid=${invalidOptionsCount}`,
    },
    {
      id: 11,
      name: "No duplicate question IDs or content fingerprints",
      passed: duplicateIdCount === 0 && duplicateFpCount === 0,
      details: `dupIds=${duplicateIdCount}, dupFingerprints=${duplicateFpCount}`,
    },
    {
      id: 12,
      name: "No invalid foreign key relationships",
      passed: invalidFkCount === 0,
      details: `invalidFKs=${invalidFkCount}`,
    },
    {
      id: 13,
      name: "No missing question content",
      passed: missingContentCount === 0,
      details: `missing=${missingContentCount}`,
    },
    {
      id: 14,
      name: "No malformed HTML, MathML or unsupported content",
      passed: malformedMarkupCount === 0,
      details: `malformed=${malformedMarkupCount}`,
    },
    {
      id: 15,
      name: "No unresolved external asset dependencies",
      passed: unresolvedAssetCount === 0,
      details: `unresolved=${unresolvedAssetCount}`,
    },
    {
      id: 16,
      name: "Correct source provenance (NEET + SYNTHETIC_DEMO_ONLY)",
      passed: invalidProvenanceCount === 0,
      details: `NEET=${neetCount}, SYNTHETIC_DEMO_ONLY=${syntheticCount}, invalid=${invalidProvenanceCount}`,
    },
    {
      id: 17,
      name: "Isolation of question content and answer keys",
      passed: leakedAnswerInContentCount === 0,
      details: `leaks=${leakedAnswerInContentCount}`,
    },
    ...(feasibility
      ? [
          {
            id: 18,
            name: "Preliminary 500-paper feasibility (90q, 9/topic, <=6/setter, 500 distinct, spread<=0.5)",
            passed: feasibility.passed,
            details: `unique=${feasibility.uniquePapersCount}/500, 9/topic=${feasibility.allTopicConstraintsMet}, <=6/setter=${feasibility.allSetterConstraintsMet}, spreads=${Object.entries(
              feasibility.spreadByTheta
            )
              .map(([k, v]) => `theta=${k}:${v.spread}`)
              .join(" ")}`,
          },
        ]
      : []),
  ];

  // Print summary
  console.log("=== GHOST PAPER Comprehensive Database Audit (18 Checks) ===");
  for (const c of checks) {
    console.log(
      `[${c.passed ? "PASS" : "FAIL"}] #${String(c.id).padStart(2, "0")} ${c.name} -> ${c.details}`
    );
  }

  if (writeDoc) {
    const matrixHeader = `| Setter | ${topics.map((t) => t.code).join(" | ")} | Total |`;
    const matrixSep = `|---|${topics.map(() => "---:").join("|")}|---:|`;
    const matrixRows = setters.map((s) => {
      const cells = topics.map((t) => setterTopicCounts.get(`${s.id}:${t.id}`) ?? 0);
      const sum = cells.reduce((a, b) => a + b, 0);
      return `| \`${s.email ?? s.id}\` | ${cells.join(" | ")} | **${sum}** |`;
    });

    const md = `# GHOST PAPER — Question Bank Audit Report

**Audit Date (UTC):** ${new Date().toISOString()}  
**Database:** Supabase PostgreSQL (read-only audit; zero records modified)

## 1. Validation Checklist (18 Checks)

| # | Validation Criterion | Status | Observed Details |
|---:|---|---|---|
${checks
  .map(
    (c) =>
      `| ${c.id} | ${c.name} | **${c.passed ? "PASS" : "FAIL"}** | ${c.details} |`
  )
  .join("\n")}

## 2. Source Provenance Breakdown

- **NEETPYQ (https://github.com/crystalcoderz/NEETPYQ):** ${neetCount} questions
- **Synthetic Demo (SYNTHETIC_DEMO_ONLY):** ${syntheticCount} questions (not externally peer-reviewed; deterministic educational templates)
- **Total Active Valid Questions:** ${questions.length}

## 3. Topic Difficulty Distribution

| Topic | Name | Count | Min (b) | Max (b) | Mean (b) | StdDev |
|---|---|---:|---:|---:|---:|---:|
${topicDiffStats
  .map(
    (s) =>
      `| \`${s.code}\` | ${s.name} | ${s.count} | ${s.min} | ${s.max} | ${s.mean} | ${s.stdDev} |`
  )
  .join("\n")}

${
  feasibility
    ? `## 4. Preliminary 500-Paper Feasibility Test (Unpersisted)

- **Papers Generated:** ${feasibility.papersGenerated}
- **Questions per Paper:** ${feasibility.questionsPerPaper}
- **Unique Paper Sets:** ${feasibility.uniquePapersCount} / 500
- **9 Questions per Topic Met:** ${feasibility.allTopicConstraintsMet}
- **<= 6 Questions per Setter Met:** ${feasibility.allSetterConstraintsMet}
- **Fairness Spread <= 0.5 at all theta in {-1, 0, +1}:** **${feasibility.passed ? "PASS" : "FAIL (requires swap-optimisation in paper-generation engine)"}**

| Ability (theta) | Min Expected Score | Max Expected Score | Mean Expected Score | Measured Spread | Target <= 0.5 |
|---:|---:|---:|---:|---:|---|
${Object.entries(feasibility.spreadByTheta)
  .map(
    ([theta, st]) =>
      `| ${theta} | ${st.min} | ${st.max} | ${st.mean} | **${st.spread}** | ${st.spread <= 0.5 ? "PASS" : "FAIL"} |`
  )
  .join("\n")}`
    : "## 4. Fairness Note\n\nQuestion bank integrity is validated independently here. Full 500-paper fairness optimisation is validated in Phase 2 (`npm run exam:demo`)."
}

## 5. Topic-by-Setter Distribution Matrix (40 Setters × 10 Topics)

${
  outOfRangeCells.length === 0
    ? "All 400 `(setter, topic)` cells are within `[7, 8]`."
    : `**Notice:** ${outOfRangeCells.length} of 400 cells are outside \`[7, 8]\`: ${outOfRangeCells
        .map((c) => `${c.setter}/${c.topic}=${c.count}`)
        .join(", ")}.`
}

${matrixHeader}
${matrixSep}
${matrixRows.join("\n")}

## 6. Findings & Proposed Solutions for Any Failed Checks

${checks
  .filter((c) => !c.passed)
  .map(
    (c) =>
      `- **Check #${c.id} (${c.name}):** ${c.details}.`
  )
  .join("\n")}
`;
    await fs.writeFile(
      path.join(process.cwd(), "docs", "QUESTION_BANK_AUDIT.md"),
      md,
      "utf8"
    );
    console.log("\nWrote docs/QUESTION_BANK_AUDIT.md");
  }

  const allPassed = checks.every((c) => c.passed);
  if (!allPassed) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("db:validate error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
