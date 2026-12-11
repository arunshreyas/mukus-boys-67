import "dotenv/config";
import path from "node:path";
import { resolveDefaultSourcePath } from "@/services/ingestion/pipeline";
import { prisma } from "@/lib/db/prisma";
import {
  decryptAnswerKey,
  decryptQuestionContent,
  encryptAnswerKey,
  encryptQuestionContent,
} from "@/services/crypto/question-cipher";
import { resolveSourceAdapter } from "@/services/ingestion/adapters";
import { computeContentFingerprint, DeduplicationRegistry } from "@/services/ingestion/deduplicator";
import { collectContentFormats, normalizeContentToBlocks } from "@/services/ingestion/normalizer";
import { generateSyntheticQuestionsForTopicDeficits } from "@/services/ingestion/synthetic-generator";
import type { ContentBlock, NormalizedOption, PublicOption } from "@/services/ingestion/types";
import { validateNormalizedQuestion } from "@/services/ingestion/validator";

async function main() {
  if (!process.env.QUESTION_ENCRYPTION_KEY?.trim()) {
    throw new Error("QUESTION_ENCRYPTION_KEY must be set in .env before reseeding");
  }

  const dbQuestions = await prisma.question.findMany({
    where: { validationStatus: "VALID" },
    select: {
      id: true,
      sourceId: true,
      sourceRepo: true,
      version: true,
      topic: { select: { code: true } },
    },
    orderBy: { id: "asc" },
  });

  if (dbQuestions.length !== 3000) {
    throw new Error(`Expected 3000 VALID questions in DB, found ${dbQuestions.length}`);
  }

  // 1. Parse source NEETPYQ items without touching external images
  const sourcePath = resolveDefaultSourcePath();
  const adapter = await resolveSourceAdapter(sourcePath, "auto");
  const rawRecords = await adapter.loadFromPath(sourcePath);

  const dedup = new DeduplicationRegistry([], []);
  const neetBySourceId = new Map<
    string,
    {
      fingerprint: string;
      blocks: ContentBlock[];
      options: PublicOption[];
      correctOptionId: string;
      contentFormats: string[];
      hasImages: boolean;
      hasMathML: boolean;
      hasHtml: boolean;
    }
  >();

  for (const raw of rawRecords) {
    if (!raw.sourceId) continue;
    const qBlocks = normalizeContentToBlocks(raw.rawQuestion);
    const normOptions: NormalizedOption[] = raw.options.map((o) => ({
      id: o.id,
      blocks: normalizeContentToBlocks(o.rawContent),
      isCorrect: o.isCorrect === true,
    }));
    const hasImage = [...qBlocks, ...normOptions.flatMap((o) => o.blocks)].some(
      (b) => b.type === "IMAGE"
    );
    if (hasImage) continue;

    const validation = validateNormalizedQuestion(raw, qBlocks, normOptions, {
      requireLocalImages: true,
    });
    if (!validation.valid) continue;

    const fingerprint = computeContentFingerprint(qBlocks, normOptions);
    const dup = dedup.checkAndRegister(raw.sourceId, fingerprint);
    if (dup.isDuplicate) continue;

    const correctOpt = normOptions.find((o) => o.isCorrect)!;
    const publicOptions: PublicOption[] = normOptions.map(({ id, blocks }) => ({ id, blocks }));
    const contentFormats = collectContentFormats(
      qBlocks,
      publicOptions.map((o) => o.blocks)
    );

    neetBySourceId.set(raw.sourceId, {
      fingerprint,
      blocks: qBlocks,
      options: publicOptions,
      correctOptionId: correctOpt.id,
      contentFormats,
      hasImages: contentFormats.includes("IMAGE"),
      hasMathML: contentFormats.includes("MATHML"),
      hasHtml: contentFormats.includes("HTML"),
    });
  }

  const syntheticRowsByTopic: Record<string, typeof dbQuestions> = {};
  const deficitsByTopicCode: Record<string, number> = {};

  interface PreparedRowUpdate {
    id: string;
    contentFingerprint: string;
    encryptedContent: ReturnType<typeof encryptQuestionContent>;
    encryptedAnswerKey: ReturnType<typeof encryptAnswerKey>;
    contentFormats: string[];
    hasImages: boolean;
    hasMathML: boolean;
    hasHtml: boolean;
  }

  const updates: PreparedRowUpdate[] = [];

  for (const row of dbQuestions) {
    const matchedNeet = row.sourceId ? neetBySourceId.get(row.sourceId) : undefined;
    if (row.sourceRepo === "https://github.com/crystalcoderz/NEETPYQ" && matchedNeet) {
      updates.push({
        id: row.id,
        contentFingerprint: matchedNeet.fingerprint,
        encryptedContent: encryptQuestionContent(
          { blocks: matchedNeet.blocks, options: matchedNeet.options },
          matchedNeet.fingerprint,
          row.version
        ),
        encryptedAnswerKey: encryptAnswerKey(
          { correctOptionId: matchedNeet.correctOptionId },
          matchedNeet.fingerprint,
          row.version
        ),
        contentFormats: matchedNeet.contentFormats,
        hasImages: matchedNeet.hasImages,
        hasMathML: matchedNeet.hasMathML,
        hasHtml: matchedNeet.hasHtml,
      });
    } else {
      const code = row.topic.code;
      syntheticRowsByTopic[code] ??= [];
      syntheticRowsByTopic[code].push(row);
      deficitsByTopicCode[code] = (deficitsByTopicCode[code] ?? 0) + 1;
    }
  }

  const generatedSynth = generateSyntheticQuestionsForTopicDeficits(
    deficitsByTopicCode,
    dedup,
    "ghost-paper-synth-reseed-2026"
  );

  const synthBuckets: Record<string, typeof generatedSynth> = {};
  for (const g of generatedSynth) {
    synthBuckets[g.topicCode] ??= [];
    synthBuckets[g.topicCode].push(g);
  }

  for (const [topicCode, rows] of Object.entries(syntheticRowsByTopic)) {
    const pool = synthBuckets[topicCode] ?? [];
    if (pool.length < rows.length) {
      throw new Error(`Insufficient generated synthetic questions for ${topicCode}: ${pool.length} < ${rows.length}`);
    }
    rows.forEach((row, idx) => {
      const item = pool[idx];
      updates.push({
        id: row.id,
        contentFingerprint: item.fingerprint,
        encryptedContent: encryptQuestionContent(
          { blocks: item.blocks, options: item.publicOptions },
          item.fingerprint,
          row.version
        ),
        encryptedAnswerKey: encryptAnswerKey(
          { correctOptionId: item.correctOptionId },
          item.fingerprint,
          row.version
        ),
        contentFormats: item.contentFormats,
        hasImages: item.hasImages,
        hasMathML: item.hasMathML,
        hasHtml: item.hasHtml,
      });
    });
  }

  if (updates.length !== 3000) {
    throw new Error(`Expected 3000 prepared updates, got ${updates.length}`);
  }

  // Persist in batches of 500 inside one transaction to keep PostgreSQL payload clean
  await prisma.$transaction(
    async (tx) => {
      for (let i = 0; i < updates.length; i += 500) {
        const chunk = updates.slice(i, i + 500);
        await tx.$executeRaw`
          UPDATE "Question" AS q
          SET
            "contentFingerprint" = u.fingerprint,
            "encryptedContent" = u.content,
            "encryptedAnswerKey" = u.answer,
            "contentFormats" = u.formats,
            "hasImages" = u.has_images,
            "hasMathML" = u.has_mathml,
            "hasHtml" = u.has_html,
            "updatedAt" = now()
          FROM jsonb_to_recordset(${JSON.stringify(
            chunk.map((c) => ({
              id: c.id,
              fingerprint: c.contentFingerprint,
              content: c.encryptedContent,
              answer: c.encryptedAnswerKey,
              formats: c.contentFormats,
              has_images: c.hasImages,
              has_mathml: c.hasMathML,
              has_html: c.hasHtml,
            }))
          )}::jsonb) AS u(
            id text,
            fingerprint text,
            content jsonb,
            answer jsonb,
            formats text[],
            has_images boolean,
            has_mathml boolean,
            has_html boolean
          )
          WHERE q.id = u.id
        `;
      }
    },
    { timeout: 60_000 }
  );

  // Verify decryption of all 3,000 persisted rows
  const verifyRows = await prisma.question.findMany({
    where: { validationStatus: "VALID" },
    select: {
      id: true,
      version: true,
      contentFingerprint: true,
      encryptedContent: true,
      encryptedAnswerKey: true,
    },
  });

  let verified = 0;
  for (const row of verifyRows) {
    const content = decryptQuestionContent(row.encryptedContent as never, row.contentFingerprint, row.version);
    const ans = decryptAnswerKey(row.encryptedAnswerKey as never, row.contentFingerprint, row.version);
    if (!content.blocks?.length || !content.options?.length || !ans.correctOptionId) {
      throw new Error(`Invalid decrypted payload for ${row.id}`);
    }
    verified += 1;
  }

  console.log("Reseed + AES-256-GCM encryption complete:", {
    neetMatched: updates.length - generatedSynth.length,
    syntheticGenerated: generatedSynth.length,
    verifiedDecrypted: verified,
  });
}

void main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
