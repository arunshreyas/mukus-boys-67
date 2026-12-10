import crypto from "node:crypto";
import type {
  DecryptedAnswerKeyPayload,
  DecryptedQuestionPayload,
  EncryptedEnvelope,
} from "@/services/ingestion/types";

const KEY_ID = "gp-master-v1";

/**
 * Derives a 32-byte AES-256 key from QUESTION_ENCRYPTION_KEY (or deterministic dev fallback
 * ONLY when NODE_ENV !== "production" and QUESTION_ENCRYPTION_KEY is unset).
 */
function resolveMasterKey(): Buffer {
  const raw = process.env.QUESTION_ENCRYPTION_KEY;
  if (raw && raw.trim().length > 0) {
    // Support 64-char hex or base64 or arbitrary passphrase hashed with domain separation
    if (/^[0-9a-fA-F]{64}$/.test(raw.trim())) {
      return Buffer.from(raw.trim(), "hex");
    }
    return crypto
      .createHash("sha256")
      .update("ghost-paper:question-key:v1:")
      .update(raw.trim())
      .digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "QUESTION_ENCRYPTION_KEY must be configured in production"
    );
  }
  // Development/test ephemeral fallback derived from DATABASE_URL or fixed dev label
  return crypto
    .createHash("sha256")
    .update("ghost-paper:dev-only-key:v1:" + (process.env.DATABASE_URL ?? "local"))
    .digest();
}

function buildAad(purpose: "content" | "answer_key", fingerprint: string, version: number): Buffer {
  return Buffer.from(`gp:${purpose}:v${version}:${fingerprint}`, "utf8");
}

export function encryptJsonPayload<T>(
  payload: T,
  purpose: "content" | "answer_key",
  fingerprint: string,
  version = 1
): EncryptedEnvelope {
  const key = resolveMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(buildAad(purpose, fingerprint, version));

  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    v: 1,
    alg: "AES-256-GCM",
    keyId: KEY_ID,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
  };
}

export function decryptJsonPayload<T>(
  envelope: EncryptedEnvelope,
  purpose: "content" | "answer_key",
  fingerprint: string,
  version = 1
): T {
  if (envelope.v !== 1 || envelope.alg !== "AES-256-GCM") {
    throw new Error(`Unsupported encryption envelope: v=${envelope.v} alg=${envelope.alg}`);
  }
  const key = resolveMasterKey();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(envelope.iv, "base64")
  );
  decipher.setAAD(buildAad(purpose, fingerprint, version));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8")) as T;
}

export function encryptQuestionContent(
  payload: DecryptedQuestionPayload,
  fingerprint: string,
  version = 1
): EncryptedEnvelope {
  return encryptJsonPayload(payload, "content", fingerprint, version);
}

export function decryptQuestionContent(
  envelope: EncryptedEnvelope,
  fingerprint: string,
  version = 1
): DecryptedQuestionPayload {
  return decryptJsonPayload<DecryptedQuestionPayload>(envelope, "content", fingerprint, version);
}

export function encryptAnswerKey(
  payload: DecryptedAnswerKeyPayload,
  fingerprint: string,
  version = 1
): EncryptedEnvelope {
  return encryptJsonPayload(payload, "answer_key", fingerprint, version);
}

export function decryptAnswerKey(
  envelope: EncryptedEnvelope,
  fingerprint: string,
  version = 1
): DecryptedAnswerKeyPayload {
  return decryptJsonPayload<DecryptedAnswerKeyPayload>(envelope, "answer_key", fingerprint, version);
}
