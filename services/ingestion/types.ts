export type ContentBlockType = "TEXT" | "HTML" | "MATHML" | "IMAGE";

export interface TextContentBlock {
  type: "TEXT";
  text: string;
}

export interface HtmlContentBlock {
  type: "HTML";
  html: string;
}

export interface MathMlContentBlock {
  type: "MATHML";
  mathml: string;
}

export interface ImageContentBlock {
  type: "IMAGE";
  src: string; // managed asset://sha256 or validated local/inline URI
  assetSha256?: string;
  alt?: string;
  width?: number;
  height?: number;
  originalUrl?: string;
}

export type ContentBlock =
  | TextContentBlock
  | HtmlContentBlock
  | MathMlContentBlock
  | ImageContentBlock;

export interface PublicOption {
  id: string; // e.g. "A", "B", "C", "D"
  blocks: ContentBlock[];
}

export interface NormalizedOption extends PublicOption {
  isCorrect: boolean;
}

export interface RawSourceOption {
  id: string;
  rawContent: string;
  isCorrect: boolean | null;
}

export interface RawSourceQuestion {
  sourceId: string | null;
  rawQuestion: string;
  chapter: string;
  subject: string;
  exam: string;
  examYear?: number | null;
  options: RawSourceOption[];
  questionType?: string;
  difficulty?: number | null;
  difficultyLabel?: string | null;
  recordIndex: number;
}

export interface EncryptedEnvelope {
  v: 1;
  alg: "AES-256-GCM";
  keyId: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface DecryptedQuestionPayload {
  blocks: ContentBlock[];
  options: PublicOption[];
}

export interface DecryptedAnswerKeyPayload {
  correctOptionId: string;
}

export type Role =
  | "ADMIN"
  | "SETTER"
  | "TRUSTEE"
  | "CENTRE_OPERATOR"
  | "INVESTIGATOR"
  | "STUDENT";

export interface RenderableQuestion {
  id: string;
  sourceId: string | null;
  subject: string;
  originalChapter: string;
  originalExam: string;
  topicCode: string;
  topicName: string;
  difficulty: number;
  blocks: ContentBlock[];
  options: PublicOption[];
  /** Only populated for explicitly authorised roles (e.g. evaluation/authorised preview) */
  correctOptionId?: string;
}

export interface ValidationFailure {
  recordIndex: number;
  sourceId: string | null;
  status: "REJECTED" | "DUPLICATE" | "UNSUPPORTED";
  reasons: string[];
}

export interface TopicShortageEntry {
  topicCode: string;
  topicName: string;
  available: number;
  target: number;
  shortage: number;
}

export interface ImportReport {
  sourceRepo: string;
  sourceRef: string;
  seed: string;
  mode: "dry-run" | "validate-only" | "import";
  totalScanned: number;
  acceptedCount: number;
  rejectedCount: number;
  duplicateCount: number;
  unsupportedCount: number;
  rejectionReasonCounts: Record<string, number>;
  failures: ValidationFailure[];
  shortageReport: {
    targetTotal: number;
    actualTotal: number;
    totalShortage: number;
    perTopic: TopicShortageEntry[];
  };
}
