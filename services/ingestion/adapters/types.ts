import type { RawSourceQuestion } from "@/services/ingestion/types";

export type SourceAdapterId = "neet" | "jee-main" | "standard-json";

export interface SourceAdapter {
  readonly id: SourceAdapterId;
  readonly defaultSourceRepo: string;
  canHandle(sourcePath: string, sampleText?: string): boolean;
  loadFromPath(sourcePath: string): Promise<RawSourceQuestion[]>;
}
