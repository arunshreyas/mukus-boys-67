import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import {
  encryptAnswerKey,
  encryptQuestionContent,
} from "@/services/crypto/question-cipher";
import { DeduplicationRegistry } from "@/services/ingestion/deduplicator";
import { generateSyntheticQuestionsForTopicDeficits } from "@/services/ingestion/synthetic-generator";

const TARGET_PER_TOPIC = 300;
const TARGET_PER_SETTER = 75;

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const seed = "ghost-paper-synth-2026";

  const [topics, setters, existingQuestions] = await Promise.all([
    prisma.topic.findMany({
      orderBy: { code: "asc" },
      include: { _count: { select: { questions: true } } },
    }),
    prisma.user.findMany({
      where: { role: "SETTER" },
      orderBy: { clerkId: "asc" },
      include: { _count: { select: { questions: true } } },
    }),
    prisma.question.findMany({
      select: {
        sourceId: true,
        contentFingerprint: true,
        topicId: true,
        setterId: true,
      },
    }),
  ]);

  if (topics.length !== 10) {
    throw new Error(`Expected 10 topics in DB, found ${topics.length}`);
  }
  if (setters.length !== 40) {
    throw new Error(`Expected 40 setters in DB, found ${setters.length}`);
  }

  const deficitsByTopicCode: Record<string, number> = {};
  let totalDeficit = 0;
  for (const t of topics) {
    const deficit = Math.max(0, TARGET_PER_TOPIC - t._count.questions);
    deficitsByTopicCode[t.code] = deficit;
    totalDeficit += deficit;
  }

  console.log("=== GHOST PAPER Synthetic Deficit Fill ===");
  console.log(`Mode: ${dryRun ? "dry-run" : "import"}`);
  console.log(`Existing questions: ${existingQuestions.length}`);
  console.log(`Total deficit to 3,000: ${totalDeficit}`);

  if (totalDeficit === 0) {
    console.log("Question bank is already at 3,000 across all 10 topics. Nothing to do.");
    return;
  }

  const dedup = new DeduplicationRegistry(
    existingQuestions.map((q) => q.sourceId).filter((id): id is string => id !== null),
    existingQuestions.map((q) => q.contentFingerprint)
  );

  const generated = generateSyntheticQuestionsForTopicDeficits(
    deficitsByTopicCode,
    dedup,
    seed
  );
  console.log(`Generated ${generated.length} unique synthetic questions.`);

  // Track setter remaining capacity (75 - currentCount) and per-(setter, topic) counts
  const setterRemaining = new Map<string, number>();
  const setterTopicCounts = new Map<string, number>();
  for (const s of setters) {
    const rem = TARGET_PER_SETTER - s._count.questions;
    if (rem < 0) {
      throw new Error(`Setter ${s.name} already exceeds ${TARGET_PER_SETTER} (${s._count.questions})`);
    }
    setterRemaining.set(s.id, rem);
  }
  for (const q of existingQuestions) {
    const key = `${q.setterId}:${q.topicId}`;
    setterTopicCounts.set(key, (setterTopicCounts.get(key) ?? 0) + 1);
  }

  const topicIdByCode = new Map(topics.map((t) => [t.code, t.id]));

  // Assign each generated question to the setter with remaining capacity and lowest count in that topic
  const assignedSetterIds: string[] = [];
  for (const item of generated) {
    const topicId = topicIdByCode.get(item.topicCode)!;
    const candidates = setters
      .filter((s) => (setterRemaining.get(s.id) ?? 0) > 0)
      .sort((a, b) => {
        const tcA = setterTopicCounts.get(`${a.id}:${topicId}`) ?? 0;
        const tcB = setterTopicCounts.get(`${b.id}:${topicId}`) ?? 0;
        if (tcA !== tcB) return tcA - tcB;
        return (setterRemaining.get(b.id) ?? 0) - (setterRemaining.get(a.id) ?? 0);
      });

    if (candidates.length === 0) {
      throw new Error("No setter capacity remaining during assignment");
    }

    const chosen = candidates[0];
    assignedSetterIds.push(chosen.id);
    setterRemaining.set(chosen.id, (setterRemaining.get(chosen.id) ?? 0) - 1);
    const key = `${chosen.id}:${topicId}`;
    setterTopicCounts.set(key, (setterTopicCounts.get(key) ?? 0) + 1);
  }

  if (dryRun) {
    console.log("Dry-run complete. No database writes performed.");
    return;
  }

  const batch = await prisma.importBatch.create({
    data: {
      sourceRepo: "SYNTHETIC_DEMO_ONLY",
      sourceRef: "curated-biology-kb-v1",
      seed,
      mode: "synthetic-deficit-fill",
      totalScanned: generated.length,
      acceptedCount: generated.length,
      rejectedCount: 0,
      duplicateCount: 0,
      unsupportedCount: 0,
      shortageReport: { deficitsByTopicCode, totalDeficit } as unknown as object,
      status: "RUNNING",
    },
  });

  const CHUNK_SIZE = 100;
  try {
    for (let start = 0; start < generated.length; start += CHUNK_SIZE) {
      const chunk = generated.slice(start, start + CHUNK_SIZE);
      await prisma.question.createMany({
        data: chunk.map((item, idx) => {
          const setterId = assignedSetterIds[start + idx];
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
            sourceRepo: item.sourceRepo,
            encryptedContent: encryptedContent as unknown as object,
            encryptedAnswerKey: encryptedAnswerKey as unknown as object,
            subject: item.subject,
            originalChapter: item.originalChapter,
            originalExam: item.originalExam,
            examYear: item.examYear,
            topicId: topicIdByCode.get(item.topicCode)!,
            setterId,
            difficulty: item.difficulty,
            difficultyProvenance: item.difficultyProvenance,
            setterProvenance: item.setterProvenance,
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

    await prisma.importBatch.update({
      where: { id: batch.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    console.log(`Successfully imported ${generated.length} synthetic questions in batch ${batch.id}.`);
  } catch (err) {
    await prisma.importBatch.update({
      where: { id: batch.id },
      data: { status: "FAILED", completedAt: new Date() },
    });
    throw err;
  }
}

main()
  .catch((err) => {
    console.error("Synthetic fill failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
