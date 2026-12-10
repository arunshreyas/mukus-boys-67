export const ABILITY_LEVELS = [-1, 0, 1] as const;
export type AbilityLevel = (typeof ABILITY_LEVELS)[number];

export interface PaperExpectedScores {
  negOne: number;
  zero: number;
  posOne: number;
}

export interface AbilityFairnessMetrics {
  abilityLevel: AbilityLevel;
  minimumExpectedScore: number;
  maximumExpectedScore: number;
  meanExpectedScore: number;
  standardDeviation: number;
  scoreSpread: number;
  passed: boolean;
}

export interface BatchFairnessEvaluation {
  threshold: number;
  passed: boolean;
  maxSpreadAcrossAbilities: number;
  metrics: AbilityFairnessMetrics[];
}

/**
 * 1PL logistic expected-score model:
 * P(correct | theta, b) = 1 / (1 + exp(-(theta - b)))
 */
export function expectedProbability(theta: number, difficultyB: number): number {
  if (!Number.isFinite(theta) || !Number.isFinite(difficultyB)) {
    throw new Error("Non-finite theta or difficulty parameter");
  }
  const diff = theta - difficultyB;
  if (diff >= 0) {
    return 1 / (1 + Math.exp(-diff));
  }
  const e = Math.exp(diff);
  return e / (1 + e);
}

export function computePaperExpectedScores(difficulties: readonly number[]): PaperExpectedScores {
  let negOne = 0;
  let zero = 0;
  let posOne = 0;
  for (const b of difficulties) {
    negOne += expectedProbability(-1, b);
    zero += expectedProbability(0, b);
    posOne += expectedProbability(1, b);
  }
  return { negOne, zero, posOne };
}

/**
 * Evaluates full-precision spread at each ability level without rounding.
 */
export function evaluateBatchFairness(
  paperScores: readonly PaperExpectedScores[],
  threshold = 0.5
): BatchFairnessEvaluation {
  if (paperScores.length === 0) {
    throw new Error("Cannot evaluate fairness on an empty paper batch");
  }

  const extract = (level: AbilityLevel): number[] =>
    paperScores.map((p) =>
      level === -1 ? p.negOne : level === 0 ? p.zero : p.posOne
    );

  const metrics: AbilityFairnessMetrics[] = ABILITY_LEVELS.map((level) => {
    const vals = extract(level);
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    for (const v of vals) {
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    const spread = max - min;
    const mean = sum / vals.length;
    const variance = vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / vals.length;
    return {
      abilityLevel: level,
      minimumExpectedScore: min,
      maximumExpectedScore: max,
      meanExpectedScore: mean,
      standardDeviation: Math.sqrt(variance),
      scoreSpread: spread,
      passed: spread <= threshold,
    };
  });

  const maxSpreadAcrossAbilities = Math.max(...metrics.map((m) => m.scoreSpread));

  return {
    threshold,
    passed: metrics.every((m) => m.passed),
    maxSpreadAcrossAbilities,
    metrics,
  };
}
