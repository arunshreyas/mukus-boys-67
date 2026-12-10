import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import {
  encryptAnswerKey,
  encryptQuestionContent,
} from "@/services/crypto/question-cipher";
import { DeduplicationRegistry } from "@/services/ingestion/deduplicator";
import { generateSyntheticQuestionsForTopicDeficits } from "@/services/ingestion/synthetic-generator";

async function main() {
  const targetId = "cmxh5jhql00h3jlwelp6td43y";
  const bad = await prisma.question.findUnique({
    where: { id: targetId },
    include: { topic: { select: { code: true } } },
  });

  if (!bad || bad.validationStatus !== "VALID") {
    console.log("Target question already remediated or not VALID; skipping.");
    return;
  }

  const existing = await prisma.question.findMany({
    select: { sourceId: true, contentFingerprint: true },
  });
  const dedup = new DeduplicationRegistry(
    existing.map((e) => e.sourceId).filter((id): id is string => id !== null),
    existing.map((e) => e.contentFingerprint)
  );

  const [replacement] = generateSyntheticQuestionsForTopicDeficits(
    { [bad.topic.code]: 1 },
    dedup,
    "ghost-paper-remediate-2026"
  );

  const encryptedContent = encryptQuestionContent(
    { blocks: replacement.blocks, options: replacement.publicOptions },
    replacement.fingerprint,
    1
  );
  const encryptedAnswerKey = encryptAnswerKey(
    { correctOptionId: replacement.correctOptionId },
    replacement.fingerprint,
    1
  );

  await prisma.$transaction([
    // Preserve original NEETPYQ record as REJECTED
    prisma.question.update({
      where: { id: bad.id },
      data: { validationStatus: "REJECTED" },
    }),
    // Insert valid replacement on exact same topicId & setterId
    prisma.question.create({
      data: {
        sourceId: `SYNTH-REM-${replacement.sourceId}`,
        sourceRepo: replacement.sourceRepo,
        encryptedContent: encryptedContent as unknown as object,
        encryptedAnswerKey: encryptedAnswerKey as unknown as object,
        subject: replacement.subject,
        originalChapter: replacement.originalChapter,
        originalExam: replacement.originalExam,
        examYear: replacement.examYear,
        topicId: bad.topicId,
        setterId: bad.setterId,
        difficulty: replacement.difficulty,
        difficultyProvenance: replacement.difficultyProvenance,
        setterProvenance: replacement.setterProvenance,
        contentFingerprint: replacement.fingerprint,
        contentFormats: replacement.contentFormats,
        hasImages: replacement.hasImages,
        hasMathML: replacement.hasMathML,
        hasHtml: replacement.hasHtml,
        importBatchId: bad.importBatchId,
        version: 1,
        validationStatus: "VALID",
      },
    }),
  ]);

  console.log(`Marked ${bad.id} (${bad.sourceId}) as REJECTED and inserted valid replacement.`);
}

main()
  .catch((err) => {
    console.error("Remediation failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
