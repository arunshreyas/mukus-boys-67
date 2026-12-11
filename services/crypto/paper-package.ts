import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { decryptQuestionContent } from "@/services/crypto/question-cipher";
import { splitSecret } from "@/services/crypto/shamir";
import { verifyExamCommitment } from "@/services/commitments/assignment-commitment";
import { assertValidExamTransition } from "@/services/exams/lifecycle";
import {
  resolveTtaKeys,
  sealTimeReleaseSecret,
  TTA_AUTHORITY_ID,
} from "@/services/time-authority/tta-service";
import type {
  ContentBlock,
  DecryptedQuestionPayload,
  EncryptedEnvelope,
} from "@/services/ingestion/types";

export const PACKAGE_PROTOCOL_VERSION = "gp-release-v1";

export class PackageCryptoError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 422;
  readonly code: string;

  constructor(
    status: 400 | 403 | 404 | 409 | 422,
    code: string,
    message: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface PaperPackageQuestion {
  id: string;
  version: number;
  position: number;
  topicCode: string;
  subject: string;
  blocks: ContentBlock[];
  options: DecryptedQuestionPayload["options"];
  hasImages: boolean;
  hasMathML: boolean;
  hasHtml: boolean;
}

export interface PlaintextExamPaperPayload {
  formatVersion: "gp-paper-payload-v1";
  examId: string;
  examName: string;
  centreId: string;
  centreCode: string;
  paperId: string;
  setName: string;
  packageVersion: number;
  durationMinutes: number;
  releaseTimeIso: string;
  startTimeIso: string;
  instructions: string[];
  questionCount: number;
  questions: PaperPackageQuestion[];
}

export interface PackageManifest {
  manifestVersion: "gp-pkg-manifest-v1";
  protocolVersion: typeof PACKAGE_PROTOCOL_VERSION;
  examId: string;
  centreId: string;
  paperId: string;
  packageVersion: number;
  commitmentHash: string;
  algorithm: "AES-256-GCM";
  keyExchangeAlgorithm: "X25519-HKDF-SHA256";
  ciphertextSha256: string;
  assetHashes: Record<string, string>;
  centrePublicKeyFingerprint: string;
  ephemeralPublicKeyPem: string;
  releaseAuthorityPublicKeyPem: string;
  releaseAuthorityFingerprint: string;
}

interface PackageSigningKeys {
  privateKey: crypto.KeyObject;
  publicKeyPem: string;
  publicKeyFingerprint: string;
  signingKeyId: string;
  isDevKey: boolean;
}

function resolvePackageSigningKeys(): PackageSigningKeys {
  const configuredPem = process.env.PACKAGE_SIGNING_PRIVATE_KEY?.trim();
  if (configuredPem) {
    const privateKey = crypto.createPrivateKey(configuredPem);
    const publicKey = crypto.createPublicKey(privateKey);
    const publicKeyPem = publicKey
      .export({ type: "spki", format: "pem" })
      .toString();
    const publicKeyFingerprint = crypto
      .createHash("sha256")
      .update(publicKeyPem, "utf8")
      .digest("hex");
    return {
      privateKey,
      publicKeyPem,
      publicKeyFingerprint,
      signingKeyId:
        process.env.PACKAGE_SIGNING_KEY_ID?.trim() || "prod-pkg-ed25519-v1",
      isDevKey: false,
    };
  }
  if (process.env.NODE_ENV === "production") {
    throw new PackageCryptoError(
      409,
      "PACKAGE_SIGNING_KEY_MISSING",
      "PACKAGE_SIGNING_PRIVATE_KEY must be configured in production"
    );
  }
  const seed32 = crypto
    .createHash("sha256")
    .update("ghost-paper:dev-only-pkg-ed25519:dev-fixed-seed-v1")
    .digest();
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed32]),
    format: "der",
    type: "pkcs8",
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const publicKeyPem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  const publicKeyFingerprint = crypto
    .createHash("sha256")
    .update(publicKeyPem, "utf8")
    .digest("hex");

  return {
    privateKey,
    publicKeyPem,
    publicKeyFingerprint,
    signingKeyId: "DEV-ONLY-PKG-ED25519-V1",
    isDevKey: true,
  };
}

function resolveTrusteeWrapKey(): Buffer {
  const raw = process.env.TRUSTEE_SHARE_WRAP_KEY?.trim();
  if (raw) {
    return /^[0-9a-fA-F]{64}$/.test(raw)
      ? Buffer.from(raw, "hex")
      : crypto
          .createHash("sha256")
          .update("ghost-paper:trustee-wrap:v1:" + raw)
          .digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new PackageCryptoError(
      409,
      "TRUSTEE_WRAP_KEY_MISSING",
      "TRUSTEE_SHARE_WRAP_KEY must be configured in production"
    );
  }
  return crypto
    .createHash("sha256")
    .update("ghost-paper:dev-only-trustee-wrap:v1:dev-fixed-seed-v1")
    .digest();
}

export function getPackageSigningPublicKeyPem(): string {
  return resolvePackageSigningKeys().publicKeyPem;
}

export interface EncryptedTrusteeShareRecord {
  trusteeId: string;
  shareIndex: number;
  ivBase64: string;
  tagBase64: string;
  ciphertextBase64: string;
}

export function encryptTrusteeShare(params: {
  examId: string;
  commitmentHash: string;
  trusteeId: string;
  shareIndex: number;
  shareValueHex: string;
}): EncryptedTrusteeShareRecord {
  const key = resolveTrusteeWrapKey();
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(
    `trustee-share-v1|${params.examId}|${params.commitmentHash}|${params.trusteeId}|${params.shareIndex}`,
    "utf8"
  );
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const enc = Buffer.concat([
    cipher.update(Buffer.from(params.shareValueHex, "hex")),
    cipher.final(),
  ]);
  return {
    trusteeId: params.trusteeId,
    shareIndex: params.shareIndex,
    ivBase64: iv.toString("base64"),
    tagBase64: cipher.getAuthTag().toString("base64"),
    ciphertextBase64: enc.toString("base64"),
  };
}

export function decryptTrusteeShare(params: {
  record: EncryptedTrusteeShareRecord;
  examId: string;
  commitmentHash: string;
}): string {
  const key = resolveTrusteeWrapKey();
  const aad = Buffer.from(
    `trustee-share-v1|${params.examId}|${params.commitmentHash}|${params.record.trusteeId}|${params.record.shareIndex}`,
    "utf8"
  );
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(params.record.ivBase64, "base64")
  );
  decipher.setAAD(aad);
  decipher.setAuthTag(Buffer.from(params.record.tagBase64, "base64"));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(params.record.ciphertextBase64, "base64")),
    decipher.final(),
  ]);
  return dec.toString("hex");
}

export function deriveCentreReleaseKey(params: {
  kTrustee: Buffer;
  kTime: Buffer;
  commitmentHash: string;
  examId: string;
  centreId: string;
}): Buffer {
  const ikm = Buffer.concat([params.kTrustee, params.kTime]);
  const derived = crypto.hkdfSync(
    "sha256",
    ikm,
    Buffer.from(params.commitmentHash, "utf8"),
    Buffer.from(`gp-release-v1|${params.examId}|${params.centreId}`, "utf8"),
    32
  );
  return Buffer.from(derived);
}

export function derivePaperContentKey(params: {
  kReleaseCentre: Buffer;
  ecdhSharedSecret: Buffer;
  commitmentHash: string;
  paperId: string;
  packageVersion: number;
}): Buffer {
  const ikm = Buffer.concat([params.kReleaseCentre, params.ecdhSharedSecret]);
  const derived = crypto.hkdfSync(
    "sha256",
    ikm,
    Buffer.from(params.commitmentHash, "utf8"),
    Buffer.from(`gp-paper-v1|${params.paperId}|v${params.packageVersion}`, "utf8"),
    32
  );
  return Buffer.from(derived);
}

export function buildPackageAad(params: {
  examId: string;
  centreId: string;
  paperId: string;
  packageVersion: number;
  commitmentHash: string;
}): string {
  return `gp-pkg-v1|${params.examId}|${params.centreId}|${params.paperId}|v${params.packageVersion}|${params.commitmentHash}`;
}

function canonicalManifestBytes(manifest: PackageManifest): Buffer {
  const ordered = {
    manifestVersion: manifest.manifestVersion,
    protocolVersion: manifest.protocolVersion,
    examId: manifest.examId,
    centreId: manifest.centreId,
    paperId: manifest.paperId,
    packageVersion: manifest.packageVersion,
    commitmentHash: manifest.commitmentHash,
    algorithm: manifest.algorithm,
    keyExchangeAlgorithm: manifest.keyExchangeAlgorithm,
    ciphertextSha256: manifest.ciphertextSha256,
    assetHashes: Object.fromEntries(
      Object.entries(manifest.assetHashes).sort(([a], [b]) => a.localeCompare(b))
    ),
    centrePublicKeyFingerprint: manifest.centrePublicKeyFingerprint,
    ephemeralPublicKeyPem: manifest.ephemeralPublicKeyPem,
    releaseAuthorityPublicKeyPem: manifest.releaseAuthorityPublicKeyPem,
    releaseAuthorityFingerprint: manifest.releaseAuthorityFingerprint,
  };
  return Buffer.from(JSON.stringify(ordered), "utf8");
}

/**
 * Encrypts all 500 frozen, commitment-verified papers for an examination.
 * Never includes answer keys in encrypted centre packages.
 */
export async function encryptExamPapers(params: {
  examId: string;
  actorId: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
  });
  if (!exam) {
    throw new PackageCryptoError(404, "EXAM_NOT_FOUND", "Examination not found");
  }
  assertValidExamTransition(exam.status, "ENCRYPTED");

  // 1. Verify frozen assignment commitment before encrypting
  const t0 = Date.now();
  const commitmentCheck = await verifyExamCommitment(params.examId);
  console.log(`[enc] verifyExamCommitment: ${Date.now() - t0}ms`);
  if (!commitmentCheck.verified) {
    throw new PackageCryptoError(
      409,
      "COMMITMENT_VERIFICATION_FAILED",
      `Cannot encrypt papers: assignment commitment verification failed (${commitmentCheck.failures.join(", ")})`
    );
  }
  const commitmentHash = commitmentCheck.commitmentHash!;

  // 2. Verify 5 distinct active trustees exist
  const trustees = await prisma.user.findMany({
    where: { role: "TRUSTEE", status: "ACTIVE" },
    orderBy: { id: "asc" },
    take: 5,
    select: { id: true },
  });
  if (trustees.length < 5) {
    throw new PackageCryptoError(
      409,
      "INSUFFICIENT_TRUSTEES",
      `Expected 5 active trustees, found ${trustees.length}`
    );
  }

  // 3. Load all 500 papers + centre credentials, plus unique questions once (avoiding 45,000x JSONB join)
  const papers = await prisma.paper.findMany({
    where: { examId: params.examId },
    select: {
      id: true,
      centreId: true,
      setName: true,
      centre: {
        select: {
          id: true,
          code: true,
          credentials: {
            where: { status: "ACTIVE" },
            orderBy: { keyVersion: "desc" },
            take: 1,
            select: {
              publicKeyPem: true,
              publicKeyFingerprint: true,
            },
          },
        },
      },
    },
    orderBy: { centreId: "asc" },
  });

  if (papers.length === 0) {
    throw new PackageCryptoError(409, "NO_PAPERS_FOUND", "No papers found for examination");
  }

  for (const p of papers) {
    if (p.centre.credentials.length === 0) {
      throw new PackageCryptoError(
        409,
        "CENTRE_CREDENTIAL_MISSING",
        `Centre ${p.centre.code} has no ACTIVE X25519 credential`
      );
    }
  }

  const t1 = Date.now();
  const paperIds = papers.map((p) => p.id);
  const paperQuestionsRaw: Array<{
    paperId: string;
    questionId: string;
    questionVersion: number;
    position: number;
  }> = [];
  const PQ_CHUNK = 100;
  for (let i = 0; i < paperIds.length; i += PQ_CHUNK) {
    const rows = await prisma.paperQuestion.findMany({
      where: { paperId: { in: paperIds.slice(i, i + PQ_CHUNK) } },
      orderBy: { position: "asc" },
      select: {
        paperId: true,
        questionId: true,
        questionVersion: true,
        position: true,
      },
    });
    paperQuestionsRaw.push(...rows);
  }
  console.log(`[enc] paperQuestionsRaw (${paperQuestionsRaw.length}): ${Date.now() - t1}ms`);

  const uniqueQuestionIds = Array.from(
    new Set(paperQuestionsRaw.map((pq) => pq.questionId))
  );
  const questionsRaw = await prisma.question.findMany({
    where: { id: { in: uniqueQuestionIds } },
    select: {
      id: true,
      version: true,
      subject: true,
      contentFingerprint: true,
      encryptedContent: true,
      hasImages: true,
      hasMathML: true,
      hasHtml: true,
      topic: { select: { code: true } },
      assets: {
        select: {
          asset: { select: { id: true, sha256: true } },
        },
      },
    },
  });

  const questionCache = new Map<
    string,
    {
      id: string;
      topicCode: string;
      subject: string;
      blocks: ContentBlock[];
      options: DecryptedQuestionPayload["options"];
      hasImages: boolean;
      hasMathML: boolean;
      hasHtml: boolean;
      assets: Array<{ id: string; sha256: string }>;
    }
  >();

  for (const q of questionsRaw) {
    let decrypted: DecryptedQuestionPayload;
    try {
      decrypted = decryptQuestionContent(
        q.encryptedContent as unknown as EncryptedEnvelope,
        q.contentFingerprint,
        q.version
      );
    } catch {
      throw new PackageCryptoError(
        409,
        "QUESTION_KEY_MISMATCH",
        "The worker could not decrypt the question bank. Verify its original QUESTION_ENCRYPTION_KEY before retrying."
      );
    }
    questionCache.set(q.id, {
      id: q.id,
      topicCode: q.topic.code,
      subject: q.subject,
      blocks: decrypted.blocks,
      options: decrypted.options,
      hasImages: q.hasImages,
      hasMathML: q.hasMathML,
      hasHtml: q.hasHtml,
      assets: q.assets.map((a) => a.asset),
    });
  }

  const pqByPaperId = new Map<string, typeof paperQuestionsRaw>();
  for (const pq of paperQuestionsRaw) {
    const list = pqByPaperId.get(pq.paperId);
    if (list) list.push(pq);
    else pqByPaperId.set(pq.paperId, [pq]);
  }

  // 4. Generate 3-of-5 Shamir K_trustee and TTA-sealed K_time
  const kTrustee = crypto.randomBytes(32);
  const kTime = crypto.randomBytes(32);
  const shares = splitSecret(kTrustee, 5, exam.requiredTrusteeApprovals);
  const encryptedTrusteeShares = trustees.map((t, idx) =>
    encryptTrusteeShare({
      examId: exam.id,
      commitmentHash,
      trusteeId: t.id,
      shareIndex: shares[idx].index,
      shareValueHex: shares[idx].valueHex,
    })
  );
  const sealedTimeEnvelope = sealTimeReleaseSecret({
    examId: exam.id,
    releaseTime: exam.releaseTime,
    commitmentHash,
    timeSecret: kTime,
  });

  const pkgSigning = resolvePackageSigningKeys();
  const ttaKeys = resolveTtaKeys();
  const packageVersion = 1;

  // 5. Encrypt each paper in memory (fast ~50-100ms for 500 papers)
  const packageRecords = papers.map((paper) => {
    const centreCred = paper.centre.credentials[0];
    const assetHashes: Record<string, string> = {};

    const paperQs = pqByPaperId.get(paper.id) ?? [];
    const questions: PaperPackageQuestion[] = paperQs.map((pq) => {
      const q = questionCache.get(pq.questionId);
      if (!q) {
        throw new PackageCryptoError(
          409,
          "QUESTION_NOT_FOUND",
          `Question ${pq.questionId} missing from cache`
        );
      }
      for (const a of q.assets) {
        assetHashes[a.id] = a.sha256;
      }
      return {
        id: q.id,
        version: pq.questionVersion,
        position: pq.position,
        topicCode: q.topicCode,
        subject: q.subject,
        blocks: q.blocks,
        options: q.options,
        hasImages: q.hasImages,
        hasMathML: q.hasMathML,
        hasHtml: q.hasHtml,
      };
    });

    const plaintextPayload: PlaintextExamPaperPayload = {
      formatVersion: "gp-paper-payload-v1",
      examId: exam.id,
      examName: exam.name,
      centreId: paper.centreId,
      centreCode: paper.centre.code,
      paperId: paper.id,
      setName: paper.setName,
      packageVersion,
      durationMinutes: exam.durationMinutes,
      releaseTimeIso: exam.releaseTime.toISOString(),
      startTimeIso: exam.startTime.toISOString(),
      instructions: [
        `Attempt all ${questions.length} single-correct multiple-choice questions.`,
        `Each question carries 1 mark. Total duration: ${exam.durationMinutes} minutes.`,
        "No answer keys are included in this examination package.",
      ],
      questionCount: questions.length,
      questions,
    };

    const kReleaseCentre = deriveCentreReleaseKey({
      kTrustee,
      kTime,
      commitmentHash,
      examId: exam.id,
      centreId: paper.centreId,
    });

    const eph = crypto.generateKeyPairSync("x25519");
    const ephPublicKeyPem = eph.publicKey
      .export({ type: "spki", format: "pem" })
      .toString();
    const centrePublicKey = crypto.createPublicKey(centreCred.publicKeyPem);
    const ecdhShared = crypto.diffieHellman({
      privateKey: eph.privateKey,
      publicKey: centrePublicKey,
    });

    const kPaper = derivePaperContentKey({
      kReleaseCentre,
      ecdhSharedSecret: ecdhShared,
      commitmentHash,
      paperId: paper.id,
      packageVersion,
    });

    const iv = crypto.randomBytes(12);
    const aad = buildPackageAad({
      examId: exam.id,
      centreId: paper.centreId,
      paperId: paper.id,
      packageVersion,
      commitmentHash,
    });

    const cipher = crypto.createCipheriv("aes-256-gcm", kPaper, iv);
    cipher.setAAD(Buffer.from(aad, "utf8"));
    const plaintextBytes = Buffer.from(JSON.stringify(plaintextPayload), "utf8");
    const ciphertext = Buffer.concat([cipher.update(plaintextBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const ciphertextBase64 = ciphertext.toString("base64");
    const ciphertextSha256 = crypto
      .createHash("sha256")
      .update(ciphertext)
      .digest("hex");

    const manifest: PackageManifest = {
      manifestVersion: "gp-pkg-manifest-v1",
      protocolVersion: PACKAGE_PROTOCOL_VERSION,
      examId: exam.id,
      centreId: paper.centreId,
      paperId: paper.id,
      packageVersion,
      commitmentHash,
      algorithm: "AES-256-GCM",
      keyExchangeAlgorithm: "X25519-HKDF-SHA256",
      ciphertextSha256,
      assetHashes,
      centrePublicKeyFingerprint: centreCred.publicKeyFingerprint,
      ephemeralPublicKeyPem: ephPublicKeyPem,
      releaseAuthorityPublicKeyPem: ttaKeys.signingPublicKeyPem,
      releaseAuthorityFingerprint: ttaKeys.signingPublicKeyFingerprint,
    };

    const manifestBytes = canonicalManifestBytes(manifest);
    const manifestHash = crypto
      .createHash("sha256")
      .update(manifestBytes)
      .digest("hex");
    const manifestSignature = crypto
      .sign(null, Buffer.from(manifestHash, "hex"), pkgSigning.privateKey)
      .toString("base64");

    return {
      examId: exam.id,
      centreId: paper.centreId,
      paperId: paper.id,
      packageVersion,
      algorithm: "AES-256-GCM",
      protocolVersion: PACKAGE_PROTOCOL_VERSION,
      ephemeralPublicKeyPem: ephPublicKeyPem,
      ivBase64: iv.toString("base64"),
      authTagBase64: authTag.toString("base64"),
      aad,
      ciphertextBase64,
      ciphertextSha256,
      assetHashesJson: assetHashes,
      manifestJson: manifest as unknown as object,
      manifestHash,
      manifestSignature,
      signingKeyId: pkgSigning.signingKeyId,
      publicKeyFingerprint: pkgSigning.publicKeyFingerprint,
      commitmentHash,
    };
  });

  // 6. Persist ReleasePolicy + EncryptedPaperPackages in batches + update Exam.status
  await prisma.releasePolicy.upsert({
    where: { examId: exam.id },
    create: {
      examId: exam.id,
      protocolVersion: PACKAGE_PROTOCOL_VERSION,
      requiredApprovals: exam.requiredTrusteeApprovals,
      totalTrustees: 5,
      releaseTime: exam.releaseTime,
      trustedTimeAuthorityId: TTA_AUTHORITY_ID,
      timeSecretEnvelope: sealedTimeEnvelope as unknown as object,
      trusteeSharesJson: encryptedTrusteeShares as unknown as object,
    },
    update: {
      releaseTime: exam.releaseTime,
      timeSecretEnvelope: sealedTimeEnvelope as unknown as object,
      trusteeSharesJson: encryptedTrusteeShares as unknown as object,
    },
  });

  // Delete any prior un-distributed packages if re-running before distribution
  await prisma.encryptedPaperPackage.deleteMany({
    where: { examId: exam.id },
  });

  const BATCH_SIZE = 20;
  for (let i = 0; i < packageRecords.length; i += BATCH_SIZE) {
    const tb = Date.now();
    await prisma.encryptedPaperPackage.createMany({
      data: packageRecords.slice(i, i + BATCH_SIZE),
    });
    console.log(`[enc] createMany batch ${i / BATCH_SIZE + 1}/25: ${Date.now() - tb}ms`);
  }

  await prisma.exam.update({
    where: { id: exam.id },
    data: { status: "ENCRYPTED" },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    action: "EXAM_PAPERS_ENCRYPTED",
    resourceType: "Exam",
    resourceId: exam.id,
    outcome: "ALLOWED",
    metadata: {
      packageCount: packageRecords.length,
      protocolVersion: PACKAGE_PROTOCOL_VERSION,
      signingKeyId: pkgSigning.signingKeyId,
    },
  });

  return {
    examId: exam.id,
    packageCount: packageRecords.length,
    protocolVersion: PACKAGE_PROTOCOL_VERSION,
    signingKeyId: pkgSigning.signingKeyId,
    publicKeyFingerprint: pkgSigning.publicKeyFingerprint,
  };
}

export function verifyEncryptedPackageIntegrity(pkg: {
  examId: string;
  centreId: string;
  paperId: string;
  packageVersion: number;
  ciphertextBase64: string;
  ciphertextSha256: string;
  manifestJson: unknown;
  manifestHash: string;
  manifestSignature: string;
  publicKeyFingerprint: string;
  commitmentHash: string;
}, pinnedPublicKeyPem?: string): { valid: boolean; reason?: string } {
  const publicKey = crypto.createPublicKey(pinnedPublicKeyPem ?? resolvePackageSigningKeys().publicKeyPem);
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
  const fingerprint = crypto.createHash("sha256").update(publicKeyPem).digest("hex");
  if (pkg.publicKeyFingerprint !== fingerprint) {
    return { valid: false, reason: "UNTRUSTED_PACKAGE_SIGNING_KEY" };
  }

  const manifest = pkg.manifestJson as PackageManifest;
  if (
    manifest.examId !== pkg.examId ||
    manifest.centreId !== pkg.centreId ||
    manifest.paperId !== pkg.paperId ||
    manifest.packageVersion !== pkg.packageVersion ||
    manifest.commitmentHash !== pkg.commitmentHash
  ) {
    return { valid: false, reason: "MANIFEST_BINDING_MISMATCH" };
  }

  const actualCiphertextSha = crypto
    .createHash("sha256")
    .update(Buffer.from(pkg.ciphertextBase64, "base64"))
    .digest("hex");
  if (
    actualCiphertextSha !== pkg.ciphertextSha256 ||
    actualCiphertextSha !== manifest.ciphertextSha256
  ) {
    return { valid: false, reason: "CIPHERTEXT_HASH_MISMATCH" };
  }

  const computedManifestHash = crypto
    .createHash("sha256")
    .update(canonicalManifestBytes(manifest))
    .digest("hex");
  if (computedManifestHash !== pkg.manifestHash) {
    return { valid: false, reason: "MANIFEST_HASH_MISMATCH" };
  }

  const sigValid = crypto.verify(
    null,
    Buffer.from(pkg.manifestHash, "hex"),
    publicKey,
    Buffer.from(pkg.manifestSignature, "base64")
  );
  if (!sigValid) {
    return { valid: false, reason: "MANIFEST_SIGNATURE_INVALID" };
  }

  return { valid: true };
}

export function decryptPaperPackageWithCentreKey(params: {
  pkg: {
    examId: string;
    centreId: string;
    paperId: string;
    packageVersion: number;
    ephemeralPublicKeyPem: string;
    ivBase64: string;
    authTagBase64: string;
    aad: string;
    ciphertextBase64: string;
    ciphertextSha256: string;
    manifestJson: unknown;
    manifestHash: string;
    manifestSignature: string;
    publicKeyFingerprint: string;
    commitmentHash: string;
  };
  centrePrivateKeyPem: string;
  kReleaseCentre: Buffer;
  packageSigningPublicKeyPem?: string;
}): PlaintextExamPaperPayload {
  const integrity = verifyEncryptedPackageIntegrity(params.pkg, params.packageSigningPublicKeyPem);
  if (!integrity.valid) {
    throw new PackageCryptoError(
      422,
      integrity.reason ?? "PACKAGE_INTEGRITY_FAILED",
      `Encrypted package integrity check failed: ${integrity.reason}`
    );
  }

  const ecdhShared = crypto.diffieHellman({
    privateKey: crypto.createPrivateKey(params.centrePrivateKeyPem),
    publicKey: crypto.createPublicKey(params.pkg.ephemeralPublicKeyPem),
  });

  const kPaper = derivePaperContentKey({
    kReleaseCentre: params.kReleaseCentre,
    ecdhSharedSecret: ecdhShared,
    commitmentHash: params.pkg.commitmentHash,
    paperId: params.pkg.paperId,
    packageVersion: params.pkg.packageVersion,
  });

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    kPaper,
    Buffer.from(params.pkg.ivBase64, "base64")
  );
  decipher.setAAD(Buffer.from(params.pkg.aad, "utf8"));
  decipher.setAuthTag(Buffer.from(params.pkg.authTagBase64, "base64"));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(params.pkg.ciphertextBase64, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8")) as PlaintextExamPaperPayload;
}
