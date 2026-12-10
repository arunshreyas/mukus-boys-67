import path from "node:path";
import { prisma } from "@/lib/db/prisma";
import {
  encryptAnswerKey,
  encryptQuestionContent,
} from "@/services/crypto/question-cipher";
import {
  computeContentFingerprint,
  DeduplicationRegistry,
} from "@/services/ingestion/deduplicator";
import { resolveQuestionDifficulty } from "@/services/ingestion/difficulty-assigner";
import {
  fetchAndStoreManagedImage,
  type FetchedImageAsset,
} from "@/services/ingestion/image-fetcher";
import {
  collectContentFormats,
  normalizeContentToBlocks,
} from "@/services/ingestion/normalizer";
import { resolveSourceAdapter } from "@/services/ingestion/adapters";
import type { SourceAdapterId } from "@/services/ingestion/adapters/types";
import {
  assignSyntheticSetters,
  buildSyntheticSetters,
} from "@/services/ingestion/setter-assigner";
import {
  buildShortageReport,
  classifyChapterToTopic,
  EXAMINATION_TOPICS,
} from "@/services/ingestion/topic-classifier";
import type {
  ContentBlock,
  ImportReport,
  NormalizedOption,
  PublicOption,
  ValidationFailure,
} from "@/services/ingestion/types";
import { validateNormalizedQuestion } from "@/services/ingestion/validator";

export interface IngestionRunOptions {
  sourcePath: string;
  adapter?: SourceAdapterId | "auto";
  sourceRepo?: string;
  sourceRef?: string;
  mode: "dry-run" | "validate-only" | "import";
  seed?: string;
  limit?: number;
  allowExternalImageFetch?: boolean;
  strict3000?: boolean;
  onProgress?: (processed: number, total: number) => void;
}

interface PreparedQuestion {
  sourceId: string | null;
  subject: string;
  originalChapter: string;
  originalExam: string;
  examYear: number | null;
  topicCode: string;
  fingerprint: string;
  difficulty: number;
  difficultyProvenance: string;
  blocks: ContentBlock[];
  publicOptions: PublicOption[];
  correctOptionId: string;
  contentFormats: string[];
  hasImages: boolean;
  hasMathML: boolean;
  hasHtml: boolean;
  assets: FetchedImageAsset[];
}

export async function runIngestionPipeline(
  opts: IngestionRunOptions
): Promise<ImportReport> {
  const adapter = await resolveSourceAdapter(opts.sourcePath, opts.adapter ?? "auto");
  const sourceRepo = opts.sourceRepo ?? adapter.defaultSourceRepo;
  const sourceRef = opts.sourceRef ?? "main";
  const seed = opts.seed ?? "ghost-paper-demo-2026";
  const allowExternalImageFetch = opts.allowExternalImageFetch ?? false;

  const rawRecords = await adapter.loadFromPath(opts.sourcePath);

  // Load existing sourceIds & fingerprints for idempotency when importing to DB
  let existingSourceIds: string[] = [];
  let existingFingerprints: string[] = [];
  if (opts.mode === "import") {
    const existing = await prisma.question.findMany({
      where: { sourceRepo },
      select: { sourceId: true, contentFingerprint: true },
    });
    existingSourceIds = existing
      .map((e) => e.sourceId)
      .filter((id): id is string => id !== null);
    existingFingerprints = existing.map((e) => e.contentFingerprint);
  }

  const dedup = new DeduplicationRegistry(existingSourceIds, existingFingerprints);
  const failures: ValidationFailure[] = [];
  const rejectionReasonCounts: Record<string, number> = {};
  const prepared: PreparedQuestion[] = [];
  const assetCache = new Map<string, FetchedImageAsset>();

  const recordFailure = (
    recordIndex: number,
    sourceId: string | null,
    status: "REJECTED" | "DUPLICATE" | "UNSUPPORTED",
    reasons: string[]
  ) => {
    failures.push({ recordIndex, sourceId, status, reasons });
    for (const r of reasons) {
      rejectionReasonCounts[r] = (rejectionReasonCounts[r] ?? 0) + 1;
    }
  };

  for (let i = 0; i < rawRecords.length; i++) {
    if (opts.limit && prepared.length >= opts.limit) break;

    const raw = rawRecords[i];
    if (opts.onProgress && (i % 100 === 0 || i === rawRecords.length - 1)) {
      opts.onProgress(i + 1, rawRecords.length);
    }

    const qBlocks = normalizeContentToBlocks(raw.rawQuestion);
    const normOptions: NormalizedOption[] = raw.options.map((o) => ({
      id: o.id,
      blocks: normalizeContentToBlocks(o.rawContent),
      isCorrect: o.isCorrect === true,
    }));

    // Handle external images
    const rowAssets: FetchedImageAsset[] = [];
    let imageError: string | null = null;

    const allBlocks = [...qBlocks, ...normOptions.flatMap((o) => o.blocks)];
    for (const block of allBlocks) {
      if (block.type === "IMAGE") {
        if (!allowExternalImageFetch) {
          imageError = "EXTERNAL_IMAGE_EXCLUDED_POLICY";
          break;
        }
        try {
          let asset = assetCache.get(block.src);
          if (!asset) {
            asset = await fetchAndStoreManagedImage(block.src);
            assetCache.set(block.src, asset);
          }
          block.assetSha256 = asset.sha256;
          block.src = `asset://${asset.sha256}`;
          rowAssets.push(asset);
        } catch (err) {
          imageError = err instanceof Error ? err.message : "IMAGE_FETCH_FAILED";
          break;
        }
      }
    }

    if (imageError) {
      recordFailure(raw.recordIndex, raw.sourceId, "REJECTED", [imageError]);
      continue;
    }

    const validation = validateNormalizedQuestion(raw, qBlocks, normOptions, {
      requireLocalImages: true,
    });
    if (!validation.valid) {
      recordFailure(raw.recordIndex, raw.sourceId, validation.status, validation.reasons);
      continue;
    }

    const fingerprint = computeContentFingerprint(qBlocks, normOptions);
    const dupCheck = dedup.checkAndRegister(raw.sourceId, fingerprint);
    if (dupCheck.isDuplicate) {
      recordFailure(raw.recordIndex, raw.sourceId, "DUPLICATE", [
        dupCheck.reason ?? "DUPLICATE",
      ]);
      continue;
    }

    const topic = classifyChapterToTopic(raw.chapter)!;
    const { difficulty, provenance } = resolveQuestionDifficulty(
      raw.difficulty,
      seed,
      fingerprint
    );

    const correctOpt = normOptions.find((o) => o.isCorrect)!;
    const publicOptions: PublicOption[] = normOptions.map(({ id, blocks }) => ({
      id,
      blocks,
    }));
    const formats = collectContentFormats(
      qBlocks,
      publicOptions.map((o) => o.blocks)
    );

    prepared.push({
      sourceId: raw.sourceId,
      subject: raw.subject.trim(),
      originalChapter: raw.chapter.trim(),
      originalExam: raw.exam.trim(),
      examYear: raw.examYear ?? null,
      topicCode: topic.code,
      fingerprint,
      difficulty,
      difficultyProvenance: provenance,
      blocks: qBlocks,
      publicOptions,
      correctOptionId: correctOpt.id,
      contentFormats: formats,
      hasImages: formats.includes("IMAGE"),
      hasMathML: formats.includes("MATHML"),
      hasHtml: formats.includes("HTML"),
      assets: rowAssets,
    });
  }

  // Assign synthetic setters across topics
  const setterResult = assignSyntheticSetters(
    prepared.map((p) => ({ fingerprint: p.fingerprint, topicCode: p.topicCode })),
    opts.strict3000 ?? false
  );

  // Build shortage report
  const countsByTopic: Record<string, number> = {};
  for (const p of prepared) {
    countsByTopic[p.topicCode] = (countsByTopic[p.topicCode] ?? 0) + 1;
  }
  const shortageReport = buildShortageReport(countsByTopic, 300);

  const duplicateCount = failures.filter((f) => f.status === "DUPLICATE").length;
  const unsupportedCount = failures.filter((f) => f.status === "UNSUPPORTED").length;
  const rejectedCount = failures.filter((f) => f.status === "REJECTED").length;

  const report: ImportReport = {
    sourceRepo,
    sourceRef,
    seed,
    mode: opts.mode,
    totalScanned: rawRecords.length,
    acceptedCount: prepared.length,
    rejectedCount,
    duplicateCount,
    unsupportedCount,
    rejectionReasonCounts,
    failures,
    shortageReport,
  };

  if (opts.mode !== "import") {
    return report;
  }

  // Persist to PostgreSQL via Prisma
  // 1. Ensure 10 Topics exist
  const topicIdByCode = new Map<string, string>();
  for (const t of EXAMINATION_TOPICS) {
    const upserted = await prisma.topic.upsert({
      where: { code: t.code },
      update: { name: t.name, description: t.description, targetCount: t.targetCount },
      create: {
        code: t.code,
        name: t.name,
        description: t.description,
        targetCount: t.targetCount,
      },
    });
    topicIdByCode.set(t.code, upserted.id);
  }

  // 2. Ensure 40 Synthetic Setters exist (preserving existing IDs by email, never setting clerkId)
  const setters = buildSyntheticSetters();
  const setterIdByCode = new Map<string, string>();
  for (const s of setters) {
    const upserted = await prisma.user.upsert({
      where: { email: s.email },
      update: { name: s.name, role: "SETTER", isSynthetic: true },
      create: {
        clerkId: null,
        email: s.email,
        name: s.name,
        role: "SETTER",
        isSynthetic: true,
        identityLinked: false,
        status: "ACTIVE",
      },
    });
    setterIdByCode.set(s.code, upserted.id);
  }

  // 3. Create ImportBatch record
  const batch = await prisma.importBatch.create({
    data: {
      sourceRepo,
      sourceRef,
      seed,
      mode: opts.mode,
      totalScanned: report.totalScanned,
      acceptedCount: report.acceptedCount,
      rejectedCount: report.rejectedCount,
      duplicateCount: report.duplicateCount,
      unsupportedCount: report.unsupportedCount,
      shortageReport: report.shortageReport as unknown as object,
      rejectionSummary: report.rejectionReasonCounts as unknown as object,
      status: "RUNNING",
    },
  });

  // 4. Upsert any local image assets
  const assetIdBySha = new Map<string, string>();
  for (const asset of assetCache.values()) {
    const upserted = await prisma.questionAsset.upsert({
      where: { sha256: asset.sha256 },
      update: {},
      create: {
        sha256: asset.sha256,
        mimeType: asset.mimeType,
        byteSize: asset.byteSize,
        storagePath: asset.storagePath,
        sourceUrlHash: asset.sourceUrlHash,
        sourceHost: asset.sourceHost,
        licenceStatus: "EXTERNAL_FETCHED_VERIFIED",
      },
    });
    assetIdBySha.set(asset.sha256, upserted.id);
  }

  // 5. Batch insert encrypted questions
  const CHUNK_SIZE = 100;
  for (let start = 0; start < prepared.length; start += CHUNK_SIZE) {
    const chunk = prepared.slice(start, start + CHUNK_SIZE);
    await prisma.question.createMany({
      data: chunk.map((item) => {
        const setter = setterResult.assignments.get(item.fingerprint)!;
        const encryptedContent = encryptQuestionContent(
          { blocks: item.blocks, options: item.publicOptions },
          item.fingerprint,
          1
        );
        const encryptedAnswerKey = encryptAnswerKey(
          { correctOptionId: item.correctOptionId },
          item.fingerprint,
          1
        );
        return {
          sourceId: item.sourceId,
          sourceRepo,
          encryptedContent: encryptedContent as unknown as object,
          encryptedAnswerKey: encryptedAnswerKey as unknown as object,
          subject: item.subject,
          originalChapter: item.originalChapter,
          originalExam: item.originalExam,
          examYear: item.examYear,
          topicId: topicIdByCode.get(item.topicCode)!,
          setterId: setterIdByCode.get(setter.code)!,
          difficulty: item.difficulty,
          difficultyProvenance: item.difficultyProvenance,
          setterProvenance: "SYNTHETIC_ROUND_ROBIN_V1",
          contentFingerprint: item.fingerprint,
          contentFormats: item.contentFormats,
          hasImages: item.hasImages,
          hasMathML: item.hasMathML,
          hasHtml: item.hasHtml,
          importBatchId: batch.id,
          version: 1,
          validationStatus: "VALID",
        };
      }),
      skipDuplicates: true,
    });
  }

  // 6. Mark batch completed
  await prisma.importBatch.update({
    where: { id: batch.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });

  return report;
}

export function resolveDefaultSourcePath(): string {
  return path.join(process.cwd(), "data", "source", "NEETPYQ", "questions.json");
}
