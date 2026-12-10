import { irtCorrectProbability } from "@/services/ingestion/difficulty-assigner";

export interface FeasibilityQuestion {
  id: string;
  topicId: string;
  setterId: string;
  difficulty: number;
}

export interface FeasibilityReport {
  papersGenerated: number;
  questionsPerPaper: number;
  uniquePapersCount: number;
  allTopicConstraintsMet: boolean;
  allSetterConstraintsMet: boolean;
  spreadByTheta: Record<string, { min: number; max: number; mean: number; spread: number }>;
  passed: boolean;
}

/**
 * Runs a preliminary 500-paper generation feasibility check:
 * - 90 questions per paper, 9 per topic, <= 6 per setter
 * - Distinct canonical question sets across all 500 papers
 * - Evaluates expected score spread at theta in {-1, 0, +1}
 */
export function runPaperGenerationFeasibility(
  questions: FeasibilityQuestion[],
  paperCount = 500
): FeasibilityReport {
  const byTopic = new Map<string, FeasibilityQuestion[]>();
  for (const q of questions) {
    const arr = byTopic.get(q.topicId) ?? [];
    arr.push(q);
    byTopic.set(q.topicId, arr);
  }

  const topicIds = [...byTopic.keys()].sort();
  if (topicIds.length !== 10) {
    throw new Error(`Expected 10 topics, got ${topicIds.length}`);
  }

  // Sort each topic's pool by difficulty so stratified 9-quantile sampling yields tight initial spread
  for (const tid of topicIds) {
    byTopic.get(tid)!.sort((a, b) => a.difficulty - b.difficulty);
  }

  const papers: FeasibilityQuestion[][] = [];
  const paperSignatures = new Set<string>();
  let allTopicConstraintsMet = true;
  let allSetterConstraintsMet = true;

  for (let p = 0; p < paperCount; p++) {
    const selected: FeasibilityQuestion[] = [];
    const setterCounts = new Map<string, number>();

    for (let tIdx = 0; tIdx < topicIds.length; tIdx++) {
      const pool = byTopic.get(topicIds[tIdx])!;
      // Divide 300-question sorted pool into 9 difficulty strata of ~33 items each
      const stratumSize = Math.floor(pool.length / 9);
      for (let s = 0; s < 9; s++) {
        const start = s * stratumSize;
        const end = s === 8 ? pool.length : (s + 1) * stratumSize;
        const span = end - start;
        // Pick with topic/stratum-specific coprime stride + setter <= 6 guard
        let picked: FeasibilityQuestion | null = null;
        const stride = 1 + ((tIdx * 5 + s) % (span - 1));
        for (let attempt = 0; attempt < span; attempt++) {
          const idx = start + ((p * stride + tIdx * 11 + s * 7 + attempt) % span);
          const candidate = pool[idx];
          if ((setterCounts.get(candidate.setterId) ?? 0) < 6) {
            picked = candidate;
            break;
          }
        }
        if (!picked) {
          // Fallback scan across whole topic pool
          picked = pool.find((c) => !selected.includes(c) && (setterCounts.get(c.setterId) ?? 0) < 6) ?? null;
        }
        if (!picked) {
          allSetterConstraintsMet = false;
          picked = pool[start + (p % span)];
        }
        selected.push(picked);
        setterCounts.set(picked.setterId, (setterCounts.get(picked.setterId) ?? 0) + 1);
      }
    }

    if (selected.length !== 90) allTopicConstraintsMet = false;
    for (const c of setterCounts.values()) {
      if (c > 6) allSetterConstraintsMet = false;
    }

    let sig = selected
      .map((q) => q.id)
      .sort()
      .join(",");
    if (paperSignatures.has(sig)) {
      // Swap one question in the last stratum to guarantee distinctness
      const lastPool = byTopic.get(topicIds[topicIds.length - 1])!;
      const lastQ = selected[selected.length - 1];
      const alt = lastPool.find(
        (c) =>
          c.id !== lastQ.id &&
          !selected.includes(c) &&
          (setterCounts.get(c.setterId) ?? 0) < 6
      );
      if (alt) {
        selected[selected.length - 1] = alt;
        sig = selected
          .map((q) => q.id)
          .sort()
          .join(",");
      }
    }
    paperSignatures.add(sig);
    papers.push(selected);
  }

  const spreadByTheta: Record<
    string,
    { min: number; max: number; mean: number; spread: number }
  > = {};

  for (const theta of [-1, 0, 1]) {
    const scores = papers.map((paper) =>
      paper.reduce((sum, q) => sum + irtCorrectProbability(theta, q.difficulty), 0)
    );
    const min = Math.min(...scores);
    const max = Math.max(...scores);
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    spreadByTheta[String(theta)] = {
      min: Number(min.toFixed(4)),
      max: Number(max.toFixed(4)),
      mean: Number(mean.toFixed(4)),
      spread: Number((max - min).toFixed(4)),
    };
  }

  const maxSpread = Math.max(...Object.values(spreadByTheta).map((s) => s.spread));

  return {
    papersGenerated: papers.length,
    questionsPerPaper: 90,
    uniquePapersCount: paperSignatures.size,
    allTopicConstraintsMet,
    allSetterConstraintsMet,
    spreadByTheta,
    passed:
      papers.length === paperCount &&
      paperSignatures.size === paperCount &&
      allTopicConstraintsMet &&
      allSetterConstraintsMet &&
      maxSpread <= 0.5,
  };
}
