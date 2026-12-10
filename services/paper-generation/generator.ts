import crypto from "node:crypto";
import {
  evaluateBatchFairness,
  expectedProbability,
  type BatchFairnessEvaluation,
  type PaperExpectedScores,
} from "@/services/fairness/irt-model";

export const GENERATOR_ALGORITHM_VERSION = "gp-stratified-swap-v1";

export interface PoolQuestion {
  id: string;
  version: number;
  topicId: string;
  setterId: string;
  difficulty: number;
  pNeg: number;
  pZero: number;
  pPos: number;
}

export interface GeneratedPaperSpec {
  centreId: string;
  setName: string;
  questionSetHash: string;
  questionIds: string[];
  questionVersions: number[];
  expectedScores: PaperExpectedScores;
}

export interface PaperGenerationResult {
  papers: GeneratedPaperSpec[];
  fairness: BatchFairnessEvaluation;
  optimisationIterations: number;
  runtimeMs: number;
}

function createSeededRng(seed: string): () => number {
  let state = crypto.createHash("sha256").update(seed, "utf8").digest().readUInt32BE(0) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeCanonicalQuestionSetHash(questionIds: readonly string[]): string {
  const canonical = [...questionIds].sort().join(",");
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function generateAndOptimisePapers(params: {
  questions: Array<{
    id: string;
    version: number;
    topicId: string;
    setterId: string;
    difficulty: number;
  }>;
  centreIds: string[];
  questionsPerTopic?: number;
  maxQuestionsPerSetter?: number;
  fairnessThreshold?: number;
  seed?: string;
  maxIterations?: number;
}): PaperGenerationResult {
  const started = Date.now();
  const questionsPerTopic = params.questionsPerTopic ?? 9;
  const maxPerSetter = params.maxQuestionsPerSetter ?? 6;
  const fairnessThreshold = params.fairnessThreshold ?? 0.5;
  const seed = params.seed ?? "ghost-paper-gen-v1";
  const maxIterations = params.maxIterations ?? 8000;
  const rng = createSeededRng(seed);

  // Stage A: Precomputation
  const byTopic = new Map<string, PoolQuestion[]>();
  for (const raw of params.questions) {
    const pq: PoolQuestion = {
      ...raw,
      pNeg: expectedProbability(-1, raw.difficulty),
      pZero: expectedProbability(0, raw.difficulty),
      pPos: expectedProbability(1, raw.difficulty),
    };
    const arr = byTopic.get(raw.topicId) ?? [];
    arr.push(pq);
    byTopic.set(raw.topicId, arr);
  }

  const topicIds = [...byTopic.keys()].sort();
  if (topicIds.length !== 10) {
    throw new Error(`Expected exactly 10 topics, found ${topicIds.length}`);
  }
  for (const tid of topicIds) {
    const pool = byTopic.get(tid)!;
    if (pool.length < questionsPerTopic) {
      throw new Error(`Topic ${tid} has only ${pool.length} questions, needs >= ${questionsPerTopic}`);
    }
    pool.sort((a, b) => a.difficulty - b.difficulty);
  }

  const numPapers = params.centreIds.length;
  const expectedTotalQuestions = topicIds.length * questionsPerTopic;

  // Stage B: Initial Constrained Stratified Generation
  interface MutablePaper {
    centreId: string;
    questions: PoolQuestion[]; // ordered by topic block (10 * 9 = 90)
    idSet: Set<string>;
    setterCounts: Map<string, number>;
    scores: PaperExpectedScores;
    hash: string;
  }

  const papers: MutablePaper[] = [];
  const usedHashes = new Set<string>();

  for (let p = 0; p < numPapers; p++) {
    let built: MutablePaper | null = null;

    for (let retry = 0; retry < 25; retry++) {
      const selected: PoolQuestion[] = [];
      const idSet = new Set<string>();
      const setterCounts = new Map<string, number>();
      let negOne = 0;
      let zero = 0;
      let posOne = 0;
      let failed = false;

      for (let tIdx = 0; tIdx < topicIds.length; tIdx++) {
        const pool = byTopic.get(topicIds[tIdx])!;
        const stratumSize = Math.floor(pool.length / questionsPerTopic);

        for (let s = 0; s < questionsPerTopic; s++) {
          const start = s * stratumSize;
          const end = s === questionsPerTopic - 1 ? pool.length : (s + 1) * stratumSize;
          const span = end - start;
          const offset = Math.floor(rng() * span);

          let chosen: PoolQuestion | null = null;
          for (let k = 0; k < span; k++) {
            const cand = pool[start + ((offset + k) % span)];
            if (!idSet.has(cand.id) && (setterCounts.get(cand.setterId) ?? 0) < maxPerSetter) {
              chosen = cand;
              break;
            }
          }
          if (!chosen) {
            // Fallback scan across full topic pool
            for (const cand of pool) {
              if (!idSet.has(cand.id) && (setterCounts.get(cand.setterId) ?? 0) < maxPerSetter) {
                chosen = cand;
                break;
              }
            }
          }
          if (!chosen) {
            failed = true;
            break;
          }

          selected.push(chosen);
          idSet.add(chosen.id);
          setterCounts.set(chosen.setterId, (setterCounts.get(chosen.setterId) ?? 0) + 1);
          negOne += chosen.pNeg;
          zero += chosen.pZero;
          posOne += chosen.pPos;
        }
        if (failed) break;
      }

      if (failed || selected.length !== expectedTotalQuestions) continue;
      const hash = computeCanonicalQuestionSetHash(selected.map((q) => q.id));
      if (usedHashes.has(hash)) continue;

      usedHashes.add(hash);
      built = {
        centreId: params.centreIds[p],
        questions: selected,
        idSet,
        setterCounts,
        scores: { negOne, zero, posOne },
        hash,
      };
      break;
    }

    if (!built) {
      throw new Error(`Failed to construct constrained unique paper for centre index ${p}`);
    }
    papers.push(built);
  }

  // Stage C: Constrained Same-Topic Fairness Optimisation
  let iterations = 0;
  let fairness = evaluateBatchFairness(
    papers.map((p) => p.scores),
    fairnessThreshold
  );

  while (!fairness.passed && iterations < maxIterations) {
    iterations++;

    // Find worst ability level
    const worstMetric = [...fairness.metrics].sort(
      (a, b) => b.scoreSpread - a.scoreSpread
    )[0];
    const targetLevel = worstMetric.abilityLevel;

    const getScore = (s: PaperExpectedScores) =>
      targetLevel === -1 ? s.negOne : targetLevel === 0 ? s.zero : s.posOne;
    const getQContrib = (q: PoolQuestion) =>
      targetLevel === -1 ? q.pNeg : targetLevel === 0 ? q.pZero : q.pPos;

    // Identify highest-score and lowest-score papers at the worst ability level
    let hiIdx = 0;
    let loIdx = 0;
    for (let i = 1; i < papers.length; i++) {
      if (getScore(papers[i].scores) > getScore(papers[hiIdx].scores)) hiIdx = i;
      if (getScore(papers[i].scores) < getScore(papers[loIdx].scores)) loIdx = i;
    }

    // Alternate between trimming hiIdx down and lifting loIdx up
    const fixHigh = iterations % 2 === 1;
    const pIdx = fixHigh ? hiIdx : loIdx;
    const paper = papers[pIdx];
    const currentMean = worstMetric.meanExpectedScore;

    // Pick a random topic slot to try improving
    const topicSlot = Math.floor(rng() * topicIds.length);
    const slotBase = topicSlot * questionsPerTopic;
    const pool = byTopic.get(topicIds[topicSlot])!;

    // In that topic slot, pick the highest-contrib question (if fixHigh) or lowest-contrib (if !fixHigh)
    let bestPos = slotBase;
    for (let offset = 1; offset < questionsPerTopic; offset++) {
      const pos = slotBase + offset;
      const curVal = getQContrib(paper.questions[pos]);
      const bestVal = getQContrib(paper.questions[bestPos]);
      if (fixHigh ? curVal > bestVal : curVal < bestVal) {
        bestPos = pos;
      }
    }

    const oldQ = paper.questions[bestPos];
    let bestReplacement: PoolQuestion | null = null;
    let bestObjective = Math.abs(getScore(paper.scores) - currentMean);

    // Sample candidates from the same topic pool
    for (let sample = 0; sample < 30; sample++) {
      const cand = pool[Math.floor(rng() * pool.length)];
      if (paper.idSet.has(cand.id)) continue;

      const candSetterCount = paper.setterCounts.get(cand.setterId) ?? 0;
      const effectiveSetterCount =
        cand.setterId === oldQ.setterId ? candSetterCount : candSetterCount + 1;
      if (effectiveSetterCount > maxPerSetter) continue;

      const newNeg = paper.scores.negOne - oldQ.pNeg + cand.pNeg;
      const newZero = paper.scores.zero - oldQ.pZero + cand.pZero;
      const newPos = paper.scores.posOne - oldQ.pPos + cand.pPos;

      const newLevelScore =
        targetLevel === -1 ? newNeg : targetLevel === 0 ? newZero : newPos;
      const dist = Math.abs(newLevelScore - currentMean);

      // Ensure we don't blow up other ability levels past maxSpread
      const otherBoundOk =
        newNeg >= fairness.metrics[0].minimumExpectedScore - 0.05 &&
        newNeg <= fairness.metrics[0].maximumExpectedScore + 0.05 &&
        newZero >= fairness.metrics[1].minimumExpectedScore - 0.05 &&
        newZero <= fairness.metrics[1].maximumExpectedScore + 0.05 &&
        newPos >= fairness.metrics[2].minimumExpectedScore - 0.05 &&
        newPos <= fairness.metrics[2].maximumExpectedScore + 0.05;

      if (dist < bestObjective && otherBoundOk) {
        bestObjective = dist;
        bestReplacement = cand;
      }
    }

    if (bestReplacement) {
      const nextIds = paper.questions.map((q, idx) =>
        idx === bestPos ? bestReplacement!.id : q.id
      );
      const nextHash = computeCanonicalQuestionSetHash(nextIds);
      if (!usedHashes.has(nextHash)) {
        usedHashes.delete(paper.hash);
        usedHashes.add(nextHash);

        paper.idSet.delete(oldQ.id);
        paper.idSet.add(bestReplacement.id);

        paper.setterCounts.set(oldQ.setterId, (paper.setterCounts.get(oldQ.setterId) ?? 1) - 1);
        paper.setterCounts.set(
          bestReplacement.setterId,
          (paper.setterCounts.get(bestReplacement.setterId) ?? 0) + 1
        );

        paper.scores = {
          negOne: paper.scores.negOne - oldQ.pNeg + bestReplacement.pNeg,
          zero: paper.scores.zero - oldQ.pZero + bestReplacement.pZero,
          posOne: paper.scores.posOne - oldQ.pPos + bestReplacement.pPos,
        };
        paper.questions[bestPos] = bestReplacement;
        paper.hash = nextHash;

        fairness = evaluateBatchFairness(
          papers.map((p) => p.scores),
          fairnessThreshold
        );
      }
    }
  }

  if (!fairness.passed) {
    throw new Error(
      `FAIRNESS_OPTIMISATION_FAILED after ${iterations} iterations: maxSpread=${fairness.maxSpreadAcrossAbilities.toFixed(
        4
      )} > ${fairnessThreshold}`
    );
  }

  // Deterministic per-paper question shuffle so topics aren't grouped 1..9, 10..18 in output
  const outputPapers: GeneratedPaperSpec[] = papers.map((p, idx) => {
    const ordered = [...p.questions];
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
    return {
      centreId: p.centreId,
      setName: `SET-${String(idx + 1).padStart(3, "0")}`,
      questionSetHash: p.hash,
      questionIds: ordered.map((q) => q.id),
      questionVersions: ordered.map((q) => q.version),
      expectedScores: p.scores,
    };
  });

  return {
    papers: outputPapers,
    fairness,
    optimisationIterations: iterations,
    runtimeMs: Date.now() - started,
  };
}
