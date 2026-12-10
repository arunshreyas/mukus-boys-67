import crypto from "node:crypto";

export const SYNTHETIC_DIFFICULTY_PROVENANCE = "SYNTHETIC_DEMO_IRT_V1";
export const EMPIRICAL_DIFFICULTY_PROVENANCE = "EMPIRICAL_SOURCE";

function seededUnitFloat(seed: string, key: string): number {
  const hash = crypto
    .createHash("sha256")
    .update(`gp:diff:${seed}:${key}`, "utf8")
    .digest();
  // Use first 4 bytes as unsigned 32-bit int -> [0, 1)
  const uint = hash.readUInt32BE(0);
  return uint / 0x100000000;
}

/**
 * Assigns a reproducible numerical difficulty parameter `b` in [-1.75, +1.75]
 * using an approximate normal-like sum of uniforms (Irwin-Hall, 3 samples),
 * rounded to 3 decimal places. Never claims empirical calibration.
 */
export function resolveQuestionDifficulty(
  sourceDifficulty: number | null | undefined,
  seed: string,
  fingerprint: string
): { difficulty: number; provenance: string } {
  if (sourceDifficulty != null && Number.isFinite(sourceDifficulty)) {
    return {
      difficulty: Number(sourceDifficulty.toFixed(3)),
      provenance: EMPIRICAL_DIFFICULTY_PROVENANCE,
    };
  }

  const u1 = seededUnitFloat(seed, `${fingerprint}:1`);
  const u2 = seededUnitFloat(seed, `${fingerprint}:2`);
  const u3 = seededUnitFloat(seed, `${fingerprint}:3`);
  // Mean 0, range [-1.75, +1.75]
  const raw = ((u1 + u2 + u3) / 3 - 0.5) * 3.5;
  const clamped = Math.max(-1.75, Math.min(1.75, raw));
  return {
    difficulty: Number(clamped.toFixed(3)),
    provenance: SYNTHETIC_DIFFICULTY_PROVENANCE,
  };
}

/**
 * 1PL IRT probability P(correct | theta, b) = 1 / (1 + exp(-(theta - b)))
 */
export function irtCorrectProbability(theta: number, difficultyB: number): number {
  return 1 / (1 + Math.exp(-(theta - difficultyB)));
}
