import fs from "node:fs/promises";
import path from "node:path";
import type { SourceAdapter } from "@/services/ingestion/adapters/types";
import type { RawSourceOption, RawSourceQuestion } from "@/services/ingestion/types";

function parseMaybeEscapedJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    // Some files in raydas970-hub/jee-main-pyq contain literal \n and \" escapes
    const unescaped = raw.replace(/\\n/g, "\n").replace(/\\"/g, '"');
    return JSON.parse(unescaped);
  }
}

async function collectJsonFiles(targetPath: string): Promise<string[]> {
  const stat = await fs.stat(targetPath);
  if (stat.isFile()) {
    return targetPath.endsWith(".json") ? [targetPath] : [];
  }
  const entries = await fs.readdir(targetPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "samples") continue;
    const full = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJsonFiles(full)));
    } else if (entry.isFile() && entry.name.endsWith(".json")) {
      files.push(full);
    }
  }
  return files.sort();
}

function mapDifficultyLabel(label: unknown): number | null {
  if (typeof label !== "string") return null;
  const norm = label.trim().toLowerCase();
  if (norm === "easy") return -0.75;
  if (norm === "medium") return 0.0;
  if (norm === "hard") return 0.75;
  return null;
}

function normalizeOptions(
  rawOptions: unknown,
  correctAnswer: unknown
): RawSourceOption[] {
  const correctKey =
    typeof correctAnswer === "string" ? correctAnswer.trim().toUpperCase() : null;

  if (Array.isArray(rawOptions)) {
    return rawOptions.map((item, idx) => {
      const obj = (typeof item === "object" && item !== null ? item : {}) as Record<
        string,
        unknown
      >;
      const id = String(obj.option ?? obj.id ?? String.fromCharCode(65 + idx))
        .trim()
        .toUpperCase();
      const rawContent = String(obj.value ?? obj.text ?? obj.content ?? "");
      const isCorrect =
        typeof obj.is_correct === "boolean"
          ? obj.is_correct
          : typeof obj.isCorrect === "boolean"
            ? obj.isCorrect
            : correctKey
              ? id === correctKey
              : null;
      return { id, rawContent, isCorrect };
    });
  }

  if (typeof rawOptions === "object" && rawOptions !== null) {
    return Object.entries(rawOptions as Record<string, unknown>).map(([k, v]) => {
      const id = k.trim().toUpperCase();
      return {
        id,
        rawContent: String(v ?? ""),
        isCorrect: correctKey ? id === correctKey : null,
      };
    });
  }

  return [];
}

export class JeeMainPyqAdapter implements SourceAdapter {
  readonly id = "jee-main" as const;
  readonly defaultSourceRepo = "https://github.com/raydas970-hub/jee-main-pyq";

  canHandle(sourcePath: string, sampleText?: string): boolean {
    if (sourcePath.toLowerCase().includes("jee")) return true;
    if (sampleText && sampleText.includes("JEE Main")) return true;
    return false;
  }

  async loadFromPath(sourcePath: string): Promise<RawSourceQuestion[]> {
    const files = await collectJsonFiles(sourcePath);
    const results: RawSourceQuestion[] = [];

    for (const file of files) {
      const raw = await fs.readFile(file, "utf8");
      const parsed = parseMaybeEscapedJson(raw) as Record<string, unknown>;
      const fileYear = typeof parsed.year === "number" ? parsed.year : null;
      const fileSession =
        typeof parsed.session === "string" && parsed.session.trim()
          ? parsed.session.trim()
          : "JEE Main";
      const questions = Array.isArray(parsed.questions) ? parsed.questions : [];

      for (const item of questions) {
        const q = (typeof item === "object" && item !== null ? item : {}) as Record<
          string,
          unknown
        >;
        const options = normalizeOptions(q.options, q.correct_answer ?? q.correctAnswer);
        const rawQuestion = String(q.question_text ?? q.question ?? "").trim();
        const subject = typeof q.subject === "string" ? q.subject.trim() : "";
        const chapter =
          typeof q.chapter === "string"
            ? q.chapter.trim()
            : typeof q.topic === "string"
              ? q.topic.trim()
              : "";
        const examYear = typeof q.year === "number" ? q.year : fileYear;

        // Detect open-ended / numerical questions cleanly as UNSUPPORTED rather than fabricating options
        const questionType =
          options.length === 0 && !q.correct_answer && !q.correctAnswer
            ? "OPEN_ENDED_OR_NUMERICAL"
            : Array.isArray(q.correct_answer) || Array.isArray(q.correctAnswers)
              ? "MULTIPLE_CORRECT_MCQ"
              : "SINGLE_CHOICE_MCQ";

        results.push({
          sourceId: q.id != null ? String(q.id).trim() : null,
          rawQuestion,
          chapter,
          subject,
          exam: fileSession,
          examYear,
          options,
          questionType,
          difficulty:
            typeof q.difficulty === "number"
              ? q.difficulty
              : mapDifficultyLabel(q.difficulty),
          difficultyLabel: typeof q.difficulty === "string" ? q.difficulty : null,
          recordIndex: results.length,
        });
      }
    }

    return results;
  }
}
