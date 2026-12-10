import assert from "node:assert/strict";
import test from "node:test";
import { canAccessQuestion, type ActorIdentity } from "@/lib/auth/permissions";
import {
  decryptAnswerKey,
  decryptQuestionContent,
  encryptAnswerKey,
  encryptQuestionContent,
} from "@/services/crypto/question-cipher";
import {
  isPrivateOrReservedIp,
  validateRemoteImageUrl,
} from "@/services/ingestion/image-fetcher";
import {
  hasUnsafeHtmlConstructs,
  sanitizeHtmlFragment,
} from "@/services/ingestion/normalizer";
import { validateNormalizedQuestion } from "@/services/ingestion/validator";

test("rejects malicious HTML scripts, event handlers, and javascript: URLs", () => {
  const malicious = '<p>Hello</p><script>alert(1)</script><img src="x" onerror="alert(2)">';
  assert.equal(hasUnsafeHtmlConstructs(malicious), true);

  const sanitized = sanitizeHtmlFragment(malicious);
  assert.equal(sanitized.includes("<script"), false);
  assert.equal(sanitized.includes("onerror"), false);

  const validation = validateNormalizedQuestion(
    {
      sourceId: "xss-1",
      rawQuestion: malicious,
      chapter: "The Living World",
      subject: "Biology",
      exam: "NEET",
      recordIndex: 0,
      options: [
        { id: "A", rawContent: "1", isCorrect: true },
        { id: "B", rawContent: "2", isCorrect: false },
      ],
    },
    [{ type: "TEXT", text: "Hello" }],
    [
      { id: "A", blocks: [{ type: "TEXT", text: "1" }], isCorrect: true },
      { id: "B", blocks: [{ type: "TEXT", text: "2" }], isCorrect: false },
    ]
  );
  assert.equal(validation.valid, false);
  assert.ok(validation.reasons.includes("UNSAFE_HTML_IN_QUESTION"));
});

test("blocks SSRF private/loopback IPs, unsafe protocols, and unapproved hosts", async () => {
  assert.equal(isPrivateOrReservedIp("127.0.0.1"), true);
  assert.equal(isPrivateOrReservedIp("169.254.169.254"), true);
  assert.equal(isPrivateOrReservedIp("10.0.0.5"), true);
  assert.equal(isPrivateOrReservedIp("192.168.1.1"), true);
  assert.equal(isPrivateOrReservedIp("::1"), true);
  assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);

  await assert.rejects(
    () => validateRemoteImageUrl("http://cdn-question-pool.getmarks.app/a.png"),
    /UNSAFE_IMAGE_PROTOCOL/
  );
  await assert.rejects(
    () => validateRemoteImageUrl("https://evil.example.com/a.png"),
    /UNAPPROVED_IMAGE_HOST/
  );
  await assert.rejects(
    () => validateRemoteImageUrl("https://169.254.169.254/latest/meta-data", new Set(["169.254.169.254"])),
    /SSRF_BLOCKED_PRIVATE_IP/
  );
});

test("AES-256-GCM encryption isolates content from answer key and binds AAD", () => {
  const fp = "test-fingerprint-123";
  const contentEnv = encryptQuestionContent(
    {
      blocks: [{ type: "TEXT", text: "Sample question" }],
      options: [
        { id: "A", blocks: [{ type: "TEXT", text: "Alpha" }] },
        { id: "B", blocks: [{ type: "TEXT", text: "Beta" }] },
      ],
    },
    fp,
    1
  );
  const keyEnv = encryptAnswerKey({ correctOptionId: "B" }, fp, 1);

  // Content envelope must not contain correctness flags
  const decContent = decryptQuestionContent(contentEnv, fp, 1);
  assert.equal("isCorrect" in decContent.options[0], false);
  assert.equal("correctOptionId" in decContent, false);

  // Answer key decrypts with matching AAD, rejects wrong fingerprint/purpose
  assert.equal(decryptAnswerKey(keyEnv, fp, 1).correctOptionId, "B");
  assert.throws(() => decryptAnswerKey(keyEnv, "wrong-fp", 1));
  assert.throws(() => decryptQuestionContent(keyEnv, fp, 1));
});

test("correct-answer and question isolation enforces role boundaries", () => {
  const setter1: ActorIdentity = {
    id: "setter-1",
    clerkId: "clerk_s1",
    email: "s1@ghostpaper.local",
    name: "S1",
    role: "SETTER",
    status: "ACTIVE",
    centreId: null,
    isSynthetic: false,
    identityLinked: true,
  };
  const student: ActorIdentity = { ...setter1, id: "stu-1", role: "STUDENT" };
  const centreOp: ActorIdentity = { ...setter1, id: "op-1", role: "CENTRE_OPERATOR", centreId: "c1" };

  assert.equal(canAccessQuestion(student, "setter-1"), false);
  assert.equal(canAccessQuestion(centreOp, "setter-1"), false);
  assert.equal(canAccessQuestion(setter1, "setter-2"), false);
  assert.equal(canAccessQuestion(setter1, "setter-1"), true);
});
