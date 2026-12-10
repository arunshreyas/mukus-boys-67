export interface SyntheticSetter {
  code: string;
  clerkId: string;
  email: string;
  name: string;
  isSynthetic: true;
}

export const SYNTHETIC_SETTER_COUNT = 40;
export const TARGET_QUESTIONS_PER_SETTER = 75;
export const TARGET_TOTAL_QUESTIONS = SYNTHETIC_SETTER_COUNT * TARGET_QUESTIONS_PER_SETTER;

export function buildSyntheticSetters(): SyntheticSetter[] {
  const setters: SyntheticSetter[] = [];
  for (let i = 1; i <= SYNTHETIC_SETTER_COUNT; i++) {
    const padded = String(i).padStart(2, "0");
    setters.push({
      code: `SYNTH-SETTER-${padded}`,
      clerkId: `synth_setter_${padded}`,
      email: `synth.setter.${padded}@ghostpaper.local`,
      name: `Synthetic Setter ${padded} (Demo)`,
      isSynthetic: true,
    });
  }
  return setters;
}

export interface SetterAssignmentCandidate {
  fingerprint: string;
  topicCode: string;
}

export interface SetterAssignmentResult {
  assignments: Map<string, SyntheticSetter>; // fingerprint -> setter
  countsBySetter: Record<string, number>;
  validForFull3000: boolean;
  diagnostics: string[];
}

/**
 * Assigns questions across 40 synthetic setters using topic-stratified round-robin
 * so every setter contributes evenly across all 10 topics.
 * Never duplicates questions; reports explicit diagnostics if total != 3,000.
 */
export function assignSyntheticSetters(
  candidates: SetterAssignmentCandidate[],
  requireFull3000 = false
): SetterAssignmentResult {
  const setters = buildSyntheticSetters();
  const assignments = new Map<string, SyntheticSetter>();
  const countsBySetter: Record<string, number> = {};
  for (const s of setters) countsBySetter[s.code] = 0;

  // Sort deterministically by topicCode then fingerprint so each topic is distributed evenly across all 40 setters
  const sorted = [...candidates].sort((a, b) => {
    if (a.topicCode !== b.topicCode) return a.topicCode.localeCompare(b.topicCode);
    return a.fingerprint.localeCompare(b.fingerprint);
  });

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    if (assignments.has(item.fingerprint)) {
      throw new Error(`Duplicate question fingerprint in setter assignment: ${item.fingerprint}`);
    }
    const setter = setters[i % SYNTHETIC_SETTER_COUNT];
    assignments.set(item.fingerprint, setter);
    countsBySetter[setter.code]++;
  }

  const diagnostics: string[] = [];
  const total = sorted.length;
  if (total !== TARGET_TOTAL_QUESTIONS) {
    diagnostics.push(
      `Question count is ${total}, short of full-scale target ${TARGET_TOTAL_QUESTIONS} by ${Math.max(0, TARGET_TOTAL_QUESTIONS - total)} questions.`
    );
  }

  const non75 = Object.entries(countsBySetter).filter(([, c]) => c !== TARGET_QUESTIONS_PER_SETTER);
  if (non75.length > 0) {
    const min = Math.min(...Object.values(countsBySetter));
    const max = Math.max(...Object.values(countsBySetter));
    diagnostics.push(
      `Setter counts range from ${min} to ${max} per setter (target is exactly ${TARGET_QUESTIONS_PER_SETTER} across ${SYNTHETIC_SETTER_COUNT} setters).`
    );
  }

  const validForFull3000 =
    total === TARGET_TOTAL_QUESTIONS && non75.length === 0 && assignments.size === total;

  if (requireFull3000 && !validForFull3000) {
    throw new Error(`Strict 3,000-question setter validation failed: ${diagnostics.join(" ")}`);
  }

  return {
    assignments,
    countsBySetter,
    validForFull3000,
    diagnostics,
  };
}
