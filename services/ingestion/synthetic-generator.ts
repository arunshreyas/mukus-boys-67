import crypto from "node:crypto";
import { computeContentFingerprint, DeduplicationRegistry } from "@/services/ingestion/deduplicator";
import { resolveQuestionDifficulty } from "@/services/ingestion/difficulty-assigner";
import { collectContentFormats, normalizeContentToBlocks } from "@/services/ingestion/normalizer";
import { SYNTHETIC_BIOLOGY_KB, type BioConcept } from "@/services/ingestion/synthetic-biology-kb";
import { EXAMINATION_TOPICS } from "@/services/ingestion/topic-classifier";
import type { ContentBlock, NormalizedOption, PublicOption } from "@/services/ingestion/types";
import { validateNormalizedQuestion } from "@/services/ingestion/validator";

export interface GeneratedSyntheticQuestion {
  sourceId: string;
  sourceRepo: "SYNTHETIC_DEMO_ONLY";
  subject: "Biology";
  originalChapter: string;
  originalExam: "GHOST_PAPER_SYNTHETIC_DEMO";
  examYear: number;
  topicCode: string;
  fingerprint: string;
  difficulty: number;
  difficultyProvenance: "SYNTHETIC_DEMO_ONLY";
  setterProvenance: "SYNTHETIC_DEMO_ONLY";
  blocks: ContentBlock[];
  publicOptions: PublicOption[];
  correctOptionId: string;
  contentFormats: string[];
  hasImages: boolean;
  hasMathML: boolean;
  hasHtml: boolean;
}

const OPTION_IDS = ["A", "B", "C", "D"] as const;

function deterministicShuffle<T>(items: T[], seedKey: string): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const hash = crypto
      .createHash("sha256")
      .update(`${seedKey}:${i}`, "utf8")
      .digest();
    const j = hash.readUInt32BE(0) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildOptionsFromStrings(
  correctText: string,
  distractors: string[],
  seedKey: string
): { options: NormalizedOption[]; correctOptionId: string } | null {
  const uniqueDistractors = [...new Set(distractors.filter((d) => d && d !== correctText))];
  if (uniqueDistractors.length < 3) return null;

  const chosen = deterministicShuffle(uniqueDistractors, `${seedKey}:dist`).slice(0, 3);
  const tagged = deterministicShuffle(
    [
      { text: correctText, isCorrect: true },
      ...chosen.map((text) => ({ text, isCorrect: false })),
    ],
    `${seedKey}:order`
  );

  const options: NormalizedOption[] = tagged.map((item, idx) => ({
    id: OPTION_IDS[idx],
    blocks: normalizeContentToBlocks(item.text),
    isCorrect: item.isCorrect,
  }));

  const correct = options.find((o) => o.isCorrect);
  if (!correct || options.some((o) => o.blocks.length === 0)) return null;
  return { options, correctOptionId: correct.id };
}

type AspectKey =
  | "category"
  | "mechanismOrFeature"
  | "biologicalRole"
  | "locationOrContext"
  | "exampleOrMarker"
  | "contrastNote";

const FORWARD_PROMPTS: Record<AspectKey, (entity: string) => string> = {
  category: (e) => `Which taxonomic or functional classification best describes <strong>${e}</strong>?`,
  mechanismOrFeature: (e) => `Identify the characteristic structural or physiological feature of <strong>${e}</strong>:`,
  biologicalRole: (e) => `What is the primary biological role or clinical significance of <strong>${e}</strong>?`,
  locationOrContext: (e) => `Where is <strong>${e}</strong> characteristically found or observed?`,
  exampleOrMarker: (e) => `Which of the following is an accurate diagnostic example or marker associated with <strong>${e}</strong>?`,
  contrastNote: (e) => `Which comparative statement accurately distinguishes <strong>${e}</strong>?`,
};

const REVERSE_PROMPTS: Record<Exclude<AspectKey, "category">, (val: string) => string> = {
  mechanismOrFeature: (v) => `Which biological entity or process is characterised by: <em>${v}</em>?`,
  biologicalRole: (v) => `Identify the entity or mechanism responsible for: <em>${v}</em>.`,
  locationOrContext: (v) => `Which biological structure or organism is characteristically located in: <em>${v}</em>?`,
  exampleOrMarker: (v) => `Which topic concept corresponds to the diagnostic example: <em>${v}</em>?`,
  contrastNote: (v) => `Which entity is accurately described by the distinction: <em>${v}</em>?`,
};

const MATHML_TOPIC_QUESTIONS: Record<string, Array<{ q: string; correct: string; distractors: string[]; chapter: string }>> = {
  "BIO-06": [
    {
      chapter: "Cell Cycle and Cell Division",
      q: `<p>If a diploid meiocyte has DNA content <math xmlns="http://www.w3.org/1998/Math/MathML"><mn>2</mn><mi>C</mi></math> and chromosome number <math xmlns="http://www.w3.org/1998/Math/MathML"><mn>2</mn><mi>n</mi><mo>=</mo><mn>16</mn></math> at G<sub>1</sub>, what are its DNA content and chromosome number after S phase?</p>`,
      correct: "4C DNA and 16 chromosomes",
      distractors: ["4C DNA and 32 chromosomes", "2C DNA and 32 chromosomes", "2C DNA and 16 chromosomes"],
    },
    {
      chapter: "Cell Cycle and Cell Division",
      q: `<p>How many meiotic divisions are required to produce <math xmlns="http://www.w3.org/1998/Math/MathML"><mn>100</mn></math> functional pollen grains in an angiosperm anther?</p>`,
      correct: "25 meiotic divisions",
      distractors: ["50 meiotic divisions", "100 meiotic divisions", "125 meiotic divisions"],
    },
  ],
  "BIO-07": [
    {
      chapter: "Photosynthesis in Higher Plants",
      q: `<p>To fix <math xmlns="http://www.w3.org/1998/Math/MathML"><mn>6</mn><mo>&#xA0;</mo><mi>C</mi><msub><mi>O</mi><mn>2</mn></msub></math> molecules into one hexose via the C<sub>3</sub> Calvin cycle, how many ATP and NADPH molecules are consumed?</p>`,
      correct: "18 ATP and 12 NADPH",
      distractors: ["30 ATP and 12 NADPH", "12 ATP and 18 NADPH", "6 ATP and 12 NADPH"],
    },
    {
      chapter: "Respiration in Plants",
      q: `<p>For complete aerobic oxidation of tripalmitin (<math xmlns="http://www.w3.org/1998/Math/MathML"><msub><mi>C</mi><mn>51</mn></msub><msub><mi>H</mi><mn>98</mn></msub><msub><mi>O</mi><mn>6</mn></msub></math>), the Respiratory Quotient (<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>R</mi><mi>Q</mi><mo>=</mo><mfrac><mrow><mi>C</mi><msub><mi>O</mi><mn>2</mn></msub></mrow><msub><mi>O</mi><mn>2</mn></msub></mfrac></math>) is approximately:</p>`,
      correct: "0.7",
      distractors: ["1.0", "0.9", "1.4"],
    },
  ],
  "BIO-08": [
    {
      chapter: "Breathing and Exchange of Gases",
      q: `<p>Vital Capacity (<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>V</mi><mi>C</mi></math>) of human lungs is defined by which spirometric relation?</p>`,
      correct: "VC = TV + IRV + ERV",
      distractors: ["VC = TV + IRV + RV", "VC = ERV + RV", "VC = TV + ERV + RV"],
    },
    {
      chapter: "Body Fluids and Circulation",
      q: `<p>With heart rate <math xmlns="http://www.w3.org/1998/Math/MathML"><mn>72</mn><mo>&#xA0;</mo><msup><mi>min</mi><mrow><mo>-</mo><mn>1</mn></mrow></msup></math> and stroke volume <math xmlns="http://www.w3.org/1998/Math/MathML"><mn>70</mn><mo>&#xA0;</mo><mi>mL</mi></math>, the resting cardiac output is approximately:</p>`,
      correct: "5040 mL/min (~5.0 L/min)",
      distractors: ["3500 mL/min (~3.5 L/min)", "7200 mL/min (~7.2 L/min)", "1420 mL/min (~1.4 L/min)"],
    },
  ],
  "BIO-09": [
    {
      chapter: "Neural Control and Coordination",
      q: `<p>During resting state, the Na<sup>+</sup>/K<sup>+</sup> pump maintains an axonal resting membrane potential near:</p>`,
      correct: "-70 mV (inside negative)",
      distractors: ["+30 mV (inside positive)", "0 mV (equipotential)", "-120 mV (hyperpolarised)"],
    },
  ],
};

export function generateSyntheticQuestionsForTopicDeficits(
  deficitsByTopicCode: Record<string, number>,
  dedup: DeduplicationRegistry,
  seed = "ghost-paper-synth-2026"
): GeneratedSyntheticQuestion[] {
  const generated: GeneratedSyntheticQuestion[] = [];
  const topicNameByCode = new Map(EXAMINATION_TOPICS.map((t) => [t.code, t.name]));

  for (const topic of EXAMINATION_TOPICS) {
    const needed = deficitsByTopicCode[topic.code] ?? 0;
    if (needed <= 0) continue;

    const concepts = SYNTHETIC_BIOLOGY_KB[topic.code] ?? [];
    if (concepts.length < 4) {
      throw new Error(`Insufficient curated concepts for ${topic.code}`);
    }

    let countForTopic = 0;
    let seq = 0;

    const tryEmit = (
      rawQuestion: string,
      chapter: string,
      correctText: string,
      distractors: string[],
      tag: string
    ) => {
      if (countForTopic >= needed) return;
      seq++;
      const seedKey = `${seed}:${topic.code}:${tag}:${seq}`;
      const built = buildOptionsFromStrings(correctText, distractors, seedKey);
      if (!built) return;

      const qBlocks = normalizeContentToBlocks(rawQuestion);
      const rawSource = {
        sourceId: `SYNTH-${topic.code}-${String(seq).padStart(4, "0")}`,
        rawQuestion,
        chapter,
        subject: "Biology",
        exam: "GHOST_PAPER_SYNTHETIC_DEMO",
        examYear: 2026,
        questionType: "SINGLE_CHOICE_MCQ",
        options: built.options.map((o) => ({
          id: o.id,
          rawContent: "",
          isCorrect: o.isCorrect,
        })),
        recordIndex: seq,
      };

      const validation = validateNormalizedQuestion(rawSource, qBlocks, built.options, {
        requireLocalImages: true,
      });
      if (!validation.valid) return;

      const fingerprint = computeContentFingerprint(qBlocks, built.options);
      const dupCheck = dedup.checkAndRegister(rawSource.sourceId, fingerprint);
      if (dupCheck.isDuplicate) return;

      const { difficulty } = resolveQuestionDifficulty(null, seed, fingerprint);
      const publicOptions: PublicOption[] = built.options.map(({ id, blocks }) => ({
        id,
        blocks,
      }));
      const formats = collectContentFormats(
        qBlocks,
        publicOptions.map((o) => o.blocks)
      );

      generated.push({
        sourceId: rawSource.sourceId,
        sourceRepo: "SYNTHETIC_DEMO_ONLY",
        subject: "Biology",
        originalChapter: chapter,
        originalExam: "GHOST_PAPER_SYNTHETIC_DEMO",
        examYear: 2026,
        topicCode: topic.code,
        fingerprint,
        difficulty,
        difficultyProvenance: "SYNTHETIC_DEMO_ONLY",
        setterProvenance: "SYNTHETIC_DEMO_ONLY",
        blocks: qBlocks,
        publicOptions,
        correctOptionId: built.correctOptionId,
        contentFormats: formats,
        hasImages: false,
        hasMathML: formats.includes("MATHML"),
        hasHtml: formats.includes("HTML"),
      });
      countForTopic++;
    };

    // 1. Curated MathML/quantitative questions for this topic
    for (const mq of MATHML_TOPIC_QUESTIONS[topic.code] ?? []) {
      tryEmit(mq.q, mq.chapter, mq.correct, mq.distractors, "mathml");
    }

    // 2. Forward attribute questions
    const forwardAspects: AspectKey[] = [
      "mechanismOrFeature",
      "biologicalRole",
      "locationOrContext",
      "exampleOrMarker",
      "contrastNote",
      "category",
    ];
    for (const aspect of forwardAspects) {
      for (let i = 0; i < concepts.length && countForTopic < needed; i++) {
        const c = concepts[i];
        const distractors = concepts
          .filter((_, idx) => idx !== i)
          .map((other) => other[aspect]);
        tryEmit(
          FORWARD_PROMPTS[aspect](c.subjectEntity),
          c.chapter,
          c[aspect],
          distractors,
          `fwd-${aspect}-${i}`
        );
      }
    }

    // 3. Reverse concept identification questions
    const reverseAspects: Array<Exclude<AspectKey, "category">> = [
      "mechanismOrFeature",
      "biologicalRole",
      "locationOrContext",
      "exampleOrMarker",
      "contrastNote",
    ];
    for (const aspect of reverseAspects) {
      for (let i = 0; i < concepts.length && countForTopic < needed; i++) {
        const c = concepts[i];
        const distractors = concepts
          .filter((_, idx) => idx !== i)
          .map((other) => other.subjectEntity);
        tryEmit(
          REVERSE_PROMPTS[aspect](c[aspect]),
          c.chapter,
          c.subjectEntity,
          distractors,
          `rev-${aspect}-${i}`
        );
      }
    }

    // 4. Comparative pair-matching questions across distinct pairs (A, B)
    const pairAspects: Array<{ key: "biologicalRole" | "mechanismOrFeature" | "locationOrContext"; label: string }> = [
      { key: "biologicalRole", label: "primary biological role" },
      { key: "mechanismOrFeature", label: "defining characteristic" },
      { key: "locationOrContext", label: "typical occurrence" },
    ];
    for (const pa of pairAspects) {
      for (let i = 0; i < concepts.length && countForTopic < needed; i++) {
        for (let j = i + 1; j < concepts.length && countForTopic < needed; j++) {
          const a = concepts[i];
          const b = concepts[j];
          const other = concepts[(j + 1) % concepts.length === i ? (j + 2) % concepts.length : (j + 1) % concepts.length];
          const rawQ = `<p>In <em>${topicNameByCode.get(topic.code)}</em>, match <strong>(I) ${a.subjectEntity}</strong> and <strong>(II) ${b.subjectEntity}</strong> with their ${pa.label}:</p>`;
          const correct = `(I) ${a[pa.key]}; (II) ${b[pa.key]}`;
          const distractors = [
            `(I) ${b[pa.key]}; (II) ${a[pa.key]}`,
            `(I) ${a[pa.key]}; (II) ${other[pa.key]}`,
            `(I) ${other[pa.key]}; (II) ${b[pa.key]}`,
          ];
          tryEmit(rawQ, a.chapter, correct, distractors, `pair-${pa.key}-${i}-${j}`);
        }
      }
    }

    if (countForTopic < needed) {
      throw new Error(
        `Topic ${topic.code} generated only ${countForTopic}/${needed} unique questions.`
      );
    }
  }

  return generated;
}
