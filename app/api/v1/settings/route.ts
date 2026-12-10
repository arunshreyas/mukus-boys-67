import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";
import { handleApiError } from "@/lib/validation/api";
import { startRequestTelemetry } from "@/lib/audit/request-logger";
import { decryptQuestionContent } from "@/services/crypto/question-cipher";
import type { EncryptedEnvelope } from "@/services/ingestion/types";

export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);

  try {
    const actor = await requireRole("TRUSTEE");

    const sampleQuestion = await prisma.question.findFirst({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        version: true,
        contentFingerprint: true,
        encryptedContent: true,
        sourceRepo: true,
      },
    });

    let sampleDecryptHealthy = false;
    let sampleDecryptDiagnostic = "No questions in bank";
    if (sampleQuestion) {
      try {
        decryptQuestionContent(
          sampleQuestion.encryptedContent as unknown as EncryptedEnvelope,
          sampleQuestion.contentFingerprint,
          sampleQuestion.version
        );
        sampleDecryptHealthy = true;
        sampleDecryptDiagnostic = "Latest question envelope decrypts cleanly with active key";
      } catch (e) {
        sampleDecryptHealthy = false;
        sampleDecryptDiagnostic =
          e instanceof Error ? e.message : "Active key cannot decrypt latest question row";
      }
    }

    const [topicsCount, questionsCount, settersCount, centresCount, credentialsCount] =
      await Promise.all([
        prisma.topic.count(),
        prisma.question.count(),
        prisma.user.count({ where: { role: "SETTER" } }),
        prisma.centre.count(),
        prisma.centreCredential.count({ where: { status: "ACTIVE" } }),
      ]);

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
    });

    return NextResponse.json({
      environment: {
        nodeEnv: process.env.NODE_ENV ?? "development",
        databaseConfigured: Boolean(process.env.DATABASE_URL),
        directUrlConfigured: Boolean(process.env.DIRECT_URL),
        clerkConfigured: Boolean(
          process.env.CLERK_SECRET_KEY && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
        ),
        clerkWebhookConfigured: Boolean(process.env.CLERK_WEBHOOK_SIGNING_SECRET),
        questionKeyExplicit: Boolean(process.env.QUESTION_ENCRYPTION_KEY?.trim()),
        commitmentKeyExplicit: Boolean(process.env.COMMITMENT_SIGNING_PRIVATE_KEY?.trim()),
        packageKeyExplicit: Boolean(process.env.PACKAGE_SIGNING_PRIVATE_KEY?.trim()),
        trusteeWrapKeyExplicit: Boolean(process.env.TRUSTEE_SHARE_WRAP_KEY?.trim()),
        ttaKeysExplicit: Boolean(
          process.env.TTA_SIGNING_PRIVATE_KEY?.trim() && process.env.TTA_SEAL_KEY?.trim()
        ),
        cronSecretConfigured: Boolean(process.env.CRON_SECRET?.trim()),
      },
      policyDefaults: {
        paperQuestionCount: 90,
        topicsRequired: 10,
        questionsPerTopic: 9,
        maxQuestionsPerSetter: 6,
        irtSpreadThreshold: 0.5,
        trusteeThreshold: "3-of-5 Shamir GF(256)",
        generationLeadHours: 3,
        distributionLeadMinutes: 30,
        offlinePayloadLimitBytes: 200,
        heartbeatIntervalSeconds: 30,
        heartbeatTimeoutSeconds: 90,
      },
      bankHealth: {
        topicsCount,
        questionsCount,
        settersCount,
        centresCount,
        activeCentreCredentials: credentialsCount,
        sampleDecryptHealthy,
        sampleDecryptDiagnostic,
      },
      requestId,
    });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
    });
    return handleApiError(err, requestId);
  }
}
