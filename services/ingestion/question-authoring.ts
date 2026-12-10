import crypto from "node:crypto";
import { z } from "zod";
import {
  encryptAnswerKey,
  encryptQuestionContent,
} from "@/services/crypto/question-cipher";

export const AuthorQuestionSchema = z.object({
  topicCode: z.string().min(2),
  subject: z.string().min(2).max(64).default("Biology"),
  originalChapter: z.string().min(2).max(120),
  promptText: z.string().min(10).max(4000),
  options: z.array(z.string().min(1).max(1000)).length(4),
  correctOptionIndex: z.number().int().min(0).max(3),
  difficulty: z.number().finite().min(-3).max(3).default(0),
});

export type AuthorQuestionInput = z.infer<typeof AuthorQuestionSchema>;

export function buildEncryptedAuthorQuestion(
  input: AuthorQuestionInput,
  version: number
) {
  const optionBodiesNorm = new Set(
    input.options.map((o) => o.trim().toLowerCase())
  );
  if (optionBodiesNorm.size !== 4) {
    throw new Error("DUPLICATE_OPTIONS");
  }

  const optionIds = ["A", "B", "C", "D"] as const;
  const correctOptionId = optionIds[input.correctOptionIndex];
  const normStr = [
    input.promptText.trim().toLowerCase(),
    ...input.options.map((o) => o.trim().toLowerCase()),
  ].join("|");
  const contentFingerprint = crypto
    .createHash("sha256")
    .update(normStr, "utf8")
    .digest("hex");

  const encryptedContent = encryptQuestionContent(
    {
      blocks: [{ type: "TEXT", text: input.promptText.trim() }],
      options: input.options.map((text, idx) => ({
        id: optionIds[idx],
        blocks: [{ type: "TEXT", text: text.trim() }],
      })),
    },
    contentFingerprint,
    version
  );

  const encryptedAnswerKey = encryptAnswerKey(
    { correctOptionId },
    contentFingerprint,
    version
  );

  return {
    contentFingerprint,
    encryptedContent,
    encryptedAnswerKey,
  };
}
