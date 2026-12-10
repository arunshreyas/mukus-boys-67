import fs from "node:fs/promises";
import { JeeMainPyqAdapter } from "@/services/ingestion/adapters/jee-main-adapter";
import { NeetPyqAdapter } from "@/services/ingestion/adapters/neet-pyq-adapter";
import { StandardJsonAdapter } from "@/services/ingestion/adapters/standard-json-adapter";
import type {
  SourceAdapter,
  SourceAdapterId,
} from "@/services/ingestion/adapters/types";

const ADAPTERS: SourceAdapter[] = [
  new JeeMainPyqAdapter(),
  new NeetPyqAdapter(),
  new StandardJsonAdapter(),
];

export async function resolveSourceAdapter(
  sourcePath: string,
  preferredId?: SourceAdapterId | "auto"
): Promise<SourceAdapter> {
  if (preferredId && preferredId !== "auto") {
    const match = ADAPTERS.find((a) => a.id === preferredId);
    if (!match) {
      throw new Error(`Unknown source adapter: ${preferredId}`);
    }
    return match;
  }

  let sampleText: string | undefined;
  try {
    const stat = await fs.stat(sourcePath);
    if (stat.isFile()) {
      sampleText = (await fs.readFile(sourcePath, "utf8")).slice(0, 512);
    }
  } catch {
    // Let adapter handle missing path errors cleanly
  }

  for (const adapter of ADAPTERS) {
    if (adapter.canHandle(sourcePath, sampleText)) {
      return adapter;
    }
  }

  return new NeetPyqAdapter();
}
