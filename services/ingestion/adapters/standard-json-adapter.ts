import fs from "node:fs/promises";
import type { SourceAdapter } from "@/services/ingestion/adapters/types";
import { parseSourceDataset } from "@/services/ingestion/source-parser";
import type { RawSourceQuestion } from "@/services/ingestion/types";

export class StandardJsonAdapter implements SourceAdapter {
  readonly id = "standard-json" as const;
  readonly defaultSourceRepo = "local-json-dataset";

  canHandle(sourcePath: string, sampleText?: string): boolean {
    if (sourcePath.endsWith(".json") && sampleText) {
      const t = sampleText.trim();
      return t.startsWith("[") || t.startsWith("{");
    }
    return false;
  }

  async loadFromPath(sourcePath: string): Promise<RawSourceQuestion[]> {
    const rawText = await fs.readFile(sourcePath, "utf8");
    return parseSourceDataset(rawText);
  }
}
