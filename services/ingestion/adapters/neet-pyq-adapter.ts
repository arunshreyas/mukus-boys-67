import fs from "node:fs/promises";
import type { SourceAdapter } from "@/services/ingestion/adapters/types";
import { parseSourceDataset } from "@/services/ingestion/source-parser";
import type { RawSourceQuestion } from "@/services/ingestion/types";

export class NeetPyqAdapter implements SourceAdapter {
  readonly id = "neet" as const;
  readonly defaultSourceRepo = "https://github.com/crystalcoderz/NEETPYQ";

  canHandle(sourcePath: string, sampleText?: string): boolean {
    if (sourcePath.toLowerCase().includes("neet")) return true;
    if (sampleText && /^Found \d+ question IDs/m.test(sampleText)) return true;
    return false;
  }

  async loadFromPath(sourcePath: string): Promise<RawSourceQuestion[]> {
    const rawText = await fs.readFile(sourcePath, "utf8");
    return parseSourceDataset(rawText);
  }
}
