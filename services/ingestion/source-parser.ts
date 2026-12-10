import type { RawSourceOption, RawSourceQuestion } from "@/services/ingestion/types";

/**
 * Parses both:
 * 1) Standard JSON arrays or `{ questions: [...] }` objects
 * 2) The actual NEETPYQ line-oriented text format found in `questions.json`
 */
export function parseSourceDataset(rawText: string): RawSourceQuestion[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    return parseJsonDataset(trimmed);
  }

  return parseNeetPyqTextFormat(rawText);
}

function parseJsonDataset(rawJson: string): RawSourceQuestion[] {
  const parsed: unknown = JSON.parse(rawJson);
  const items: unknown[] = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" &&
        parsed !== null &&
        "questions" in parsed &&
        Array.isArray((parsed as { questions: unknown[] }).questions)
      ? (parsed as { questions: unknown[] }).questions
      : [];

  return items.map((item, idx) => {
    const rec = (typeof item === "object" && item !== null ? item : {}) as Record<
      string,
      unknown
    >;
    const rawOpts = Array.isArray(rec.options) ? rec.options : [];
    const options: RawSourceOption[] = rawOpts.map((opt, optIdx) => {
      if (typeof opt === "object" && opt !== null) {
        const o = opt as Record<string, unknown>;
        return {
          id: String(o.id ?? o.label ?? String.fromCharCode(65 + optIdx)).trim(),
          rawContent: String(o.text ?? o.content ?? o.rawContent ?? ""),
          isCorrect:
            typeof o.isCorrect === "boolean"
              ? o.isCorrect
              : typeof o.correct === "boolean"
                ? o.correct
                : null,
        };
      }
      return {
        id: String.fromCharCode(65 + optIdx),
        rawContent: String(opt ?? ""),
        isCorrect: null,
      };
    });

    return {
      sourceId: rec.id != null ? String(rec.id).trim() : rec.sourceId != null ? String(rec.sourceId).trim() : null,
      rawQuestion: String(rec.question ?? rec.prompt ?? rec.rawQuestion ?? ""),
      chapter: String(rec.chapter ?? ""),
      subject: String(rec.subject ?? ""),
      exam: String(rec.exam ?? ""),
      questionType: rec.questionType != null ? String(rec.questionType) : "SINGLE_CHOICE_MCQ",
      difficulty: typeof rec.difficulty === "number" ? rec.difficulty : null,
      options,
      recordIndex: idx,
    };
  });
}

function parseNeetPyqTextFormat(rawText: string): RawSourceQuestion[] {
  // Split at each block starting with "ID:"
  const normalized = rawText.replace(/\r\n/g, "\n");
  const blocks = normalized.split(/\n(?=ID:\s*)/);

  // If the first block is the header ("Found N question IDs to fetch."), skip it
  const startIdx = blocks[0]?.startsWith("ID:") ? 0 : 1;
  const results: RawSourceQuestion[] = [];

  for (let i = startIdx; i < blocks.length; i++) {
    const block = blocks[i].trim();
    if (!block) continue;

    const idMatch = block.match(/^ID:\s*(.*)$/m);
    const qMatch = block.match(/^Question:\s*([\s\S]*?)(?=\nChapter:|\nSubject:|\nExam:|\nOptions:)/m);
    const chMatch = block.match(/^Chapter:\s*(.*)$/m);
    const subMatch = block.match(/^Subject:\s*(.*)$/m);
    const examMatch = block.match(/^Exam:\s*(.*)$/m);
    const optsIdx = block.search(/^Options:\s*(?:\n|$)/m);
    const optsRaw =
      optsIdx >= 0
        ? block.slice(optsIdx).replace(/^Options:\s*\n?/, "")
        : "";

    const options: RawSourceOption[] = [];
    if (optsRaw.trim()) {
      const optBlocks = optsRaw.trim().split(/\n(?=[A-Za-z0-9]+:\s)/);
      for (const optLine of optBlocks) {
        const m = optLine.match(/^([A-Za-z0-9]+):\s*([\s\S]*?)\s*(?:\(Correct:\s*(True|False|true|false)\))?\s*$/);
        if (m) {
          options.push({
            id: m[1].trim().toUpperCase(),
            rawContent: m[2].trim(),
            isCorrect: m[3] ? m[3].toLowerCase() === "true" : null,
          });
        } else if (optLine.trim()) {
          options.push({
            id: "",
            rawContent: optLine.trim(),
            isCorrect: null,
          });
        }
      }
    }

    results.push({
      sourceId: idMatch?.[1]?.trim() || null,
      rawQuestion: qMatch?.[1]?.trim() ?? "",
      chapter: chMatch?.[1]?.trim() ?? "",
      subject: subMatch?.[1]?.trim() ?? "",
      exam: examMatch?.[1]?.trim() ?? "",
      questionType: "SINGLE_CHOICE_MCQ",
      difficulty: null,
      options,
      recordIndex: results.length,
    });
  }

  return results;
}
