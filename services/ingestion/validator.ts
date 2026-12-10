import {
  hasUnsafeHtmlConstructs,
  isBalancedMathMl,
} from "@/services/ingestion/normalizer";
import { classifyChapterToTopic } from "@/services/ingestion/topic-classifier";
import type {
  ContentBlock,
  NormalizedOption,
  RawSourceQuestion,
} from "@/services/ingestion/types";

export type QuestionValidationResult =
  | {
      valid: true;
      status: "VALID";
      reasons: [];
    }
  | {
      valid: false;
      status: "REJECTED" | "UNSUPPORTED";
      reasons: string[];
    };

export interface ValidationOptions {
  /** If true, reject any IMAGE block whose src is still an external http(s) URL instead of a verified local asset:// */
  requireLocalImages?: boolean;
}

export function validateNormalizedQuestion(
  raw: RawSourceQuestion,
  questionBlocks: ContentBlock[],
  options: NormalizedOption[],
  validationOpts: ValidationOptions = { requireLocalImages: true }
): QuestionValidationResult {
  const reasons: string[] = [];
  let isUnsupported = false;

  if (raw.questionType && raw.questionType !== "SINGLE_CHOICE_MCQ") {
    isUnsupported = true;
    reasons.push(`UNSUPPORTED_QUESTION_TYPE:${raw.questionType}`);
  }

  if (hasUnsafeHtmlConstructs(raw.rawQuestion)) {
    reasons.push("UNSAFE_HTML_IN_QUESTION");
  }

  if (questionBlocks.length === 0) {
    reasons.push("MISSING_QUESTION_CONTENT");
  }

  if (!raw.subject.trim()) reasons.push("MISSING_SUBJECT");
  if (!raw.chapter.trim()) reasons.push("MISSING_CHAPTER");
  if (!raw.exam.trim()) reasons.push("MISSING_EXAM");

  const topic = classifyChapterToTopic(raw.chapter);
  if (!topic) {
    reasons.push(`INVALID_TOPIC_CHAPTER:${raw.chapter || "EMPTY"}`);
  }

  if (raw.difficulty != null && !Number.isFinite(raw.difficulty)) {
    reasons.push("INVALID_DIFFICULTY_VALUE");
  }

  if (options.length < 2) {
    reasons.push("MISSING_OR_INSUFFICIENT_OPTIONS");
  }

  const seenOptionIds = new Set<string>();
  const seenOptionBodies = new Set<string>();
  let correctCount = 0;

  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    const rawOpt = raw.options[i];
    if (!opt.id) {
      reasons.push(`MISSING_OPTION_ID_AT_${i}`);
    } else if (seenOptionIds.has(opt.id)) {
      reasons.push(`DUPLICATE_OPTION_ID:${opt.id}`);
    } else {
      seenOptionIds.add(opt.id);
    }

    const bodyKey = JSON.stringify(opt.blocks);
    if (seenOptionBodies.has(bodyKey)) {
      reasons.push(`DUPLICATE_OPTION_CONTENT:${opt.id || i}`);
    } else {
      seenOptionBodies.add(bodyKey);
    }

    if (rawOpt && hasUnsafeHtmlConstructs(rawOpt.rawContent)) {
      reasons.push(`UNSAFE_HTML_IN_OPTION:${opt.id || i}`);
    }

    if (opt.blocks.length === 0) {
      reasons.push(`EMPTY_OPTION_CONTENT:${opt.id || i}`);
    }

    if (rawOpt?.isCorrect === true) {
      correctCount++;
    } else if (rawOpt?.isCorrect === null) {
      reasons.push(`MISSING_CORRECTNESS_FLAG:${opt.id || i}`);
    }
  }

  if (correctCount === 0) {
    reasons.push("MISSING_CORRECT_ANSWER");
  } else if (correctCount > 1) {
    reasons.push(`MULTIPLE_CORRECT_ANSWERS:${correctCount}`);
  }

  // Validate all MathML and IMAGE blocks across question and options
  const allBlocks: ContentBlock[] = [
    ...questionBlocks,
    ...options.flatMap((o) => o.blocks),
  ];

  for (const block of allBlocks) {
    if (block.type === "MATHML" && !isBalancedMathMl(block.mathml)) {
      reasons.push("MALFORMED_MATHML");
    }
    if (block.type === "IMAGE") {
      if (!block.src) {
        reasons.push("MISSING_IMAGE_SRC");
      } else if (
        validationOpts.requireLocalImages !== false &&
        !block.src.startsWith("asset://")
      ) {
        reasons.push("EXTERNAL_IMAGE_NOT_LOCALIZED");
      }
    }
  }

  if (reasons.length === 0) {
    return { valid: true, status: "VALID", reasons: [] };
  }

  return {
    valid: false,
    status: isUnsupported ? "UNSUPPORTED" : "REJECTED",
    reasons: [...new Set(reasons)],
  };
}
