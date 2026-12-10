import type { TopicShortageEntry } from "@/services/ingestion/types";

export interface TopicDefinition {
  code: string;
  name: string;
  description: string;
  chapters: string[];
  targetCount: number;
}

export const EXAMINATION_TOPICS: TopicDefinition[] = [
  {
    code: "BIO-01",
    name: "Diversity & Classification of Living Organisms",
    description: "Taxonomy, binomial nomenclature, and biological classification",
    chapters: ["The Living World", "Biological Classification"],
    targetCount: 300,
  },
  {
    code: "BIO-02",
    name: "Plant Kingdom & Comparative Botany",
    description: "Algae, bryophytes, pteridophytes, gymnosperms, and angiosperms",
    chapters: ["Plant Kingdom"],
    targetCount: 300,
  },
  {
    code: "BIO-03",
    name: "Animal Kingdom & Comparative Zoology",
    description: "Non-chordates, chordates, and comparative animal taxonomy",
    chapters: ["Animal Kingdom"],
    targetCount: 300,
  },
  {
    code: "BIO-04",
    name: "Plant Morphology & Anatomy",
    description: "External morphology and internal tissue anatomy of flowering plants",
    chapters: ["Morphology of Flowering Plants", "Anatomy of Flowering Plants"],
    targetCount: 300,
  },
  {
    code: "BIO-05",
    name: "Animal Tissues, Organisation & Locomotion",
    description: "Animal tissue types, structural organisation, skeletal & muscular systems",
    chapters: ["Structural Organisation in Animals", "Locomotion and Movement"],
    targetCount: 300,
  },
  {
    code: "BIO-06",
    name: "Cell Biology & Cell Division",
    description: "Cell structure, organelles, mitosis, and meiosis",
    chapters: ["Cell - The Unit of Life", "Cell Cycle and Cell Division"],
    targetCount: 300,
  },
  {
    code: "BIO-07",
    name: "Plant Physiology & Development",
    description: "Photosynthesis, cellular respiration, and plant growth regulators",
    chapters: [
      "Photosynthesis in Higher Plants",
      "Respiration in Plants",
      "Plant - Growth and Development",
    ],
    targetCount: 300,
  },
  {
    code: "BIO-08",
    name: "Human Gas Exchange, Circulation & Excretion",
    description: "Respiration, body fluids, cardiac cycle, and excretory physiology",
    chapters: [
      "Breathing and Exchange of Gases",
      "Body Fluids and Circulation",
      "Excretory Products and their Elimination",
    ],
    targetCount: 300,
  },
  {
    code: "BIO-09",
    name: "Neural & Endocrine Coordination",
    description: "Nervous system signalling, sensory organs, and hormonal integration",
    chapters: ["Neural Control and Coordination", "Chemical Coordination and Integration"],
    targetCount: 300,
  },
  {
    code: "BIO-10",
    name: "Human Reproduction & Reproductive Health",
    description: "Reproductive health, contraception, and assisted reproductive technologies",
    chapters: ["Reproductive Health"],
    targetCount: 300,
  },
];

const CHAPTER_TO_TOPIC = new Map<string, TopicDefinition>();
for (const topic of EXAMINATION_TOPICS) {
  for (const ch of topic.chapters) {
    CHAPTER_TO_TOPIC.set(ch.trim().toLowerCase(), topic);
  }
}

export function classifyChapterToTopic(chapter: string): TopicDefinition | null {
  if (!chapter) return null;
  return CHAPTER_TO_TOPIC.get(chapter.trim().toLowerCase()) ?? null;
}

export function buildShortageReport(
  countsByTopicCode: Record<string, number>,
  targetPerTopic = 300
): {
  targetTotal: number;
  actualTotal: number;
  totalShortage: number;
  perTopic: TopicShortageEntry[];
} {
  const perTopic: TopicShortageEntry[] = EXAMINATION_TOPICS.map((t) => {
    const available = countsByTopicCode[t.code] ?? 0;
    const shortage = Math.max(0, targetPerTopic - available);
    return {
      topicCode: t.code,
      topicName: t.name,
      available,
      target: targetPerTopic,
      shortage,
    };
  });

  const targetTotal = EXAMINATION_TOPICS.length * targetPerTopic;
  const actualTotal = perTopic.reduce((sum, entry) => sum + entry.available, 0);
  const totalShortage = Math.max(0, targetTotal - actualTotal);

  return { targetTotal, actualTotal, totalShortage, perTopic };
}
