import crypto from "node:crypto";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { prisma } from "@/lib/db/prisma";
import {
  assertValidExamTransition,
  LifecycleError,
} from "@/services/exams/lifecycle";
import { validateExamPaperBatchIndependently } from "@/services/paper-generation/batch-validator";

export const MANIFEST_FORMAT_VERSION = "gp-commitment-v1";

interface SigningKeyMaterial {
  privateKey: crypto.KeyObject;
  publicKeyPem: string;
  publicKeyFingerprint: string;
  signingKeyId: string;
  isDevKey: boolean;
}

function resolveSigningKeyMaterial(): SigningKeyMaterial {
  const configuredPem = process.env.COMMITMENT_SIGNING_PRIVATE_KEY?.trim();
  if (configuredPem) {
    const privateKey = crypto.createPrivateKey(configuredPem);
    const publicKey = crypto.createPublicKey(privateKey);
    const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
    const publicKeyFingerprint = crypto
      .createHash("sha256")
      .update(publicKeyPem, "utf8")
      .digest("hex");
    return {
      privateKey,
      publicKeyPem,
      publicKeyFingerprint,
      signingKeyId: process.env.COMMITMENT_SIGNING_KEY_ID?.trim() || "prod-ed25519-v1",
      isDevKey: false,
    };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "COMMITMENT_SIGNING_PRIVATE_KEY must be configured in production"
    );
  }

  // Deterministic development-only Ed25519 key derived from local DATABASE_URL
  const seed32 = crypto
    .createHash("sha256")
    .update("ghost-paper:dev-only-ed25519:" + (process.env.DATABASE_URL ?? "local"))
    .digest();
  // PKCS#8 DER prefix for Ed25519 private key (RFC 8410)
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed32]),
    format: "der",
    type: "pkcs8",
  });
  const publicKey = crypto.createPublicKey(privateKey);
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const publicKeyFingerprint = crypto
    .createHash("sha256")
    .update(publicKeyPem, "utf8")
    .digest("hex");

  return {
    privateKey,
    publicKeyPem,
    publicKeyFingerprint,
    signingKeyId: "DEV-ONLY-ED25519-V1",
    isDevKey: true,
  };
}

export async function buildCanonicalAssignmentManifest(examId: string) {
  const exam = await prisma.exam.findUnique({ where: { id: examId } });
  if (!exam) throw new Error(`Exam not found: ${examId}`);

  const run = exam.activeGenerationRunId
    ? await prisma.generationRun.findUnique({ where: { id: exam.activeGenerationRunId } })
    : null;
  if (!run) throw new Error(`No active generation run for exam ${examId}`);

  const fairnessReports = await prisma.fairnessReport.findMany({
    where: { generationRunId: run.id },
    orderBy: { abilityLevel: "asc" },
    select: {
      abilityLevel: true,
      minimumExpectedScore: true,
      maximumExpectedScore: true,
      meanExpectedScore: true,
      scoreSpread: true,
      passed: true,
    },
  });

  const papers = await prisma.paper.findMany({
    where: { examId },
    orderBy: { centreId: "asc" },
    select: {
      id: true,
      centreId: true,
      setName: true,
      questionSetHash: true,
    },
  });

  const paperQuestionsRaw: Array<{
    paperId: string;
    questionId: string;
    questionVersion: number;
    position: number;
  }> = [];
  const PQ_CHUNK = 100;
  for (let i = 0; i < papers.length; i += PQ_CHUNK) {
    const chunkIds = papers.slice(i, i + PQ_CHUNK).map((p) => p.id);
    const rows = await prisma.paperQuestion.findMany({
      where: { paperId: { in: chunkIds } },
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

  const pqByPaper = new Map<string, typeof paperQuestionsRaw>();
  for (const pq of paperQuestionsRaw) {
    const arr = pqByPaper.get(pq.paperId);
    if (arr) arr.push(pq);
    else pqByPaper.set(pq.paperId, [pq]);
  }

  const manifest = {
    manifestVersion: MANIFEST_FORMAT_VERSION,
    examId: exam.id,
    examConfig: {
      name: exam.name,
      deliveryMode: exam.deliveryMode,
      releaseTime: exam.releaseTime.toISOString(),
      startTime: exam.startTime.toISOString(),
      endTime: exam.endTime.toISOString(),
      questionCount: exam.questionCount,
      questionsPerTopic: exam.questionsPerTopic,
      maxQuestionsPerSetter: exam.maxQuestionsPerSetter,
      fairnessThreshold: exam.fairnessThreshold,
      requiredTrusteeApprovals: exam.requiredTrusteeApprovals,
    },
    generationRun: {
      id: run.id,
      algorithmVersion: run.algorithmVersion,
      randomSeed: run.randomSeed,
      generatedPaperCount: run.generatedPaperCount,
    },
    fairnessReports,
    papers: papers.map((p) => ({
      paperId: p.id,
      centreId: p.centreId,
      setName: p.setName,
      questionSetHash: p.questionSetHash,
      questions: (pqByPaper.get(p.id) ?? []).map((pq) => ({
        questionId: pq.questionId,
        questionVersion: pq.questionVersion,
        position: pq.position,
      })),
    })),
  };

  const canonicalJson = JSON.stringify(manifest);
  const commitmentHash = crypto
    .createHash("sha256")
    .update(canonicalJson, "utf8")
    .digest("hex");

  return { manifest, commitmentHash, generationRunId: run.id };
}

export async function freezeAndSignExamCommitment(params: {
  examId: string;
  actorId: string;
  actorRole: string;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({ where: { id: params.examId } });
  if (!exam) {
    throw new LifecycleError(422, "EXAM_NOT_FOUND", "Examination not found");
  }

  assertValidExamTransition(exam.status, "FROZEN");

  const validation = await validateExamPaperBatchIndependently(params.examId);
  if (!validation.passed) {
    throw new LifecycleError(
      422,
      "CANNOT_FREEZE_INVALID_BATCH",
      `Independent validation failed: ${validation.failures.join("; ")}`
    );
  }

  const { manifest, commitmentHash, generationRunId } =
    await buildCanonicalAssignmentManifest(params.examId);

  const keyMaterial = resolveSigningKeyMaterial();
  const signature = crypto
    .sign(null, Buffer.from(commitmentHash, "hex"), keyMaterial.privateKey)
    .toString("base64");

  const frozenAt = new Date();
  const [updatedExam, commitment] = await prisma.$transaction(async (tx) => {
    await tx.paper.updateMany({
      where: { examId: params.examId },
      data: { status: "FROZEN" },
    });

    const ex = await tx.exam.update({
      where: { id: params.examId },
      data: { status: "FROZEN", frozenAt },
    });

    const comm = await tx.assignmentCommitment.create({
      data: {
        examId: params.examId,
        generationRunId,
        manifestVersion: MANIFEST_FORMAT_VERSION,
        manifestJson: manifest as unknown as object,
        commitmentHash,
        signature,
        signingKeyId: keyMaterial.signingKeyId,
        publicKeyFingerprint: keyMaterial.publicKeyFingerprint,
        publicKeyPem: keyMaterial.publicKeyPem,
        isDevKey: keyMaterial.isDevKey,
      },
    });

    return [ex, comm] as const;
  }, { timeout: 60_000 });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: "EXAM_FREEZE_AND_SIGN_COMMITMENT",
    resourceType: "AssignmentCommitment",
    resourceId: commitment.id,
    outcome: "ALLOWED",
    metadata: {
      examId: params.examId,
      commitmentHash,
      signingKeyId: commitment.signingKeyId,
      isDevKey: commitment.isDevKey,
    },
  });

  return { exam: updatedExam, commitment };
}

export async function verifyExamCommitment(examId: string) {
  const stored = await prisma.assignmentCommitment.findUnique({
    where: { examId },
    select: {
      commitmentHash: true,
      publicKeyPem: true,
      signature: true,
      isDevKey: true,
      signingKeyId: true,
      publicKeyFingerprint: true,
      createdAt: true,
    },
  });
  if (!stored) {
    return {
      verified: false,
      hashMatches: false,
      signatureValid: false,
      failures: ["COMMITMENT_NOT_FOUND"],
    };
  }

  const { commitmentHash: recomputedHash } =
    await buildCanonicalAssignmentManifest(examId);

  const hashMatches = recomputedHash === stored.commitmentHash;
  let signatureValid = false;
  try {
    signatureValid = crypto.verify(
      null,
      Buffer.from(stored.commitmentHash, "hex"),
      stored.publicKeyPem,
      Buffer.from(stored.signature, "base64")
    );
  } catch {
    signatureValid = false;
  }

  const failures: string[] = [];
  if (!hashMatches) failures.push("MANIFEST_HASH_MISMATCH_ASSIGNMENT_TAMPERED");
  if (!signatureValid) failures.push("ED25519_SIGNATURE_INVALID");

  return {
    verified: hashMatches && signatureValid,
    hashMatches,
    signatureValid,
    isDevKey: stored.isDevKey,
    signingKeyId: stored.signingKeyId,
    publicKeyFingerprint: stored.publicKeyFingerprint,
    commitmentHash: stored.commitmentHash,
    recomputedHash,
    createdAt: stored.createdAt,
    failures,
  };
}
