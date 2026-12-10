-- CreateEnum
CREATE TYPE "CredentialStatus" AS ENUM ('PENDING', 'ACTIVE', 'ROTATED', 'REVOKED');

-- CreateEnum
CREATE TYPE "DistributionStatus" AS ENUM ('PENDING', 'AVAILABLE', 'DOWNLOADING', 'DOWNLOADED', 'VERIFIED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReleaseChannel" AS ENUM ('ONLINE_API', 'OFFLINE_SMS_COMPACT');

-- CreateEnum
CREATE TYPE "IncidentSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "LeakCaseStatus" AS ENUM ('OPEN', 'ANALYSING', 'COMPLETED', 'INCONCLUSIVE', 'CLOSED');

-- CreateTable
CREATE TABLE "CentreCredential" (
    "id" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL,
    "algorithm" TEXT NOT NULL DEFAULT 'X25519',
    "publicKeyPem" TEXT NOT NULL,
    "publicKeyFingerprint" TEXT NOT NULL,
    "status" "CredentialStatus" NOT NULL DEFAULT 'PENDING',
    "isDevKey" BOOLEAN NOT NULL DEFAULT false,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,
    "createdBy" TEXT,

    CONSTRAINT "CentreCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EncryptedPaperPackage" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "paperId" TEXT NOT NULL,
    "packageVersion" INTEGER NOT NULL DEFAULT 1,
    "algorithm" TEXT NOT NULL DEFAULT 'AES-256-GCM',
    "protocolVersion" TEXT NOT NULL DEFAULT 'gp-release-v1',
    "ephemeralPublicKeyPem" TEXT NOT NULL,
    "ivBase64" TEXT NOT NULL,
    "authTagBase64" TEXT NOT NULL,
    "aad" TEXT NOT NULL,
    "ciphertextBase64" TEXT NOT NULL,
    "ciphertextSha256" TEXT NOT NULL,
    "assetHashesJson" JSONB NOT NULL,
    "manifestJson" JSONB NOT NULL,
    "manifestHash" TEXT NOT NULL,
    "manifestSignature" TEXT NOT NULL,
    "signingKeyId" TEXT NOT NULL,
    "publicKeyFingerprint" TEXT NOT NULL,
    "commitmentHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EncryptedPaperPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaperDistribution" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "status" "DistributionStatus" NOT NULL DEFAULT 'PENDING',
    "downloadAttempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3),
    "downloadedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaperDistribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReleasePolicy" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "protocolVersion" TEXT NOT NULL DEFAULT 'gp-release-v1',
    "requiredApprovals" INTEGER NOT NULL DEFAULT 3,
    "totalTrustees" INTEGER NOT NULL DEFAULT 5,
    "releaseTime" TIMESTAMP(3) NOT NULL,
    "trustedTimeAuthorityId" TEXT NOT NULL,
    "timeSecretEnvelope" JSONB NOT NULL,
    "trusteeSharesJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleasePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReleaseApproval" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "trusteeId" TEXT NOT NULL,
    "shareIndex" INTEGER NOT NULL,
    "commitmentHash" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "signingKeyFingerprint" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ReleaseApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrustedTimeAuthorization" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "authorityId" TEXT NOT NULL,
    "releaseTime" TIMESTAMP(3) NOT NULL,
    "authorizedAt" TIMESTAMP(3) NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "nonce" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "publicKeyFingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AUTHORIZED',

    CONSTRAINT "TrustedTimeAuthorization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReleaseEnvelope" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "channel" "ReleaseChannel" NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "payloadSizeBytes" INTEGER NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseEnvelope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReleaseEvent" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT,
    "actorId" TEXT,
    "eventType" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reasonCode" TEXT,
    "channel" "ReleaseChannel",
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreReleaseReceipt" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "channel" "ReleaseChannel" NOT NULL,
    "decryptedAt" TIMESTAMP(3),
    "verifiedOffline" BOOLEAN NOT NULL DEFAULT false,
    "printedCopies" INTEGER,
    "acknowledgedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentreReleaseReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityIncident" (
    "id" TEXT NOT NULL,
    "incidentType" TEXT NOT NULL,
    "severity" "IncidentSeverity" NOT NULL,
    "status" "IncidentStatus" NOT NULL DEFAULT 'OPEN',
    "examId" TEXT,
    "centreId" TEXT,
    "actorId" TEXT,
    "auditLogId" TEXT,
    "description" TEXT NOT NULL,
    "evidenceRefs" JSONB,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedBy" TEXT,
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "SecurityIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeakCase" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "submittedBy" TEXT NOT NULL,
    "evidenceHash" TEXT NOT NULL,
    "status" "LeakCaseStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeakCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeakEvidence" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "itemIndex" INTEGER NOT NULL,
    "rawText" TEXT NOT NULL,
    "normalizedText" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,

    CONSTRAINT "LeakEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeakMatch" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "evidenceIndex" INTEGER NOT NULL,
    "questionId" TEXT,
    "matchType" TEXT NOT NULL,
    "similarity" DOUBLE PRECISION NOT NULL,
    "isAmbiguous" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,

    CONSTRAINT "LeakMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttributionHypothesis" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "candidateType" TEXT NOT NULL,
    "candidateIds" TEXT[],
    "coverageCount" INTEGER NOT NULL,
    "heuristicScore" DOUBLE PRECISION NOT NULL,
    "limitations" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,

    CONSTRAINT "AttributionHypothesis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestigationReport" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "matchedCount" INTEGER NOT NULL,
    "unmatchedCount" INTEGER NOT NULL,
    "decoyCount" INTEGER NOT NULL,
    "algorithmVersion" TEXT NOT NULL,
    "summaryJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvestigationReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CentreCredential_publicKeyFingerprint_key" ON "CentreCredential"("publicKeyFingerprint");

-- CreateIndex
CREATE INDEX "CentreCredential_centreId_status_idx" ON "CentreCredential"("centreId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CentreCredential_centreId_keyVersion_key" ON "CentreCredential"("centreId", "keyVersion");

-- CreateIndex
CREATE UNIQUE INDEX "EncryptedPaperPackage_paperId_key" ON "EncryptedPaperPackage"("paperId");

-- CreateIndex
CREATE INDEX "EncryptedPaperPackage_examId_centreId_idx" ON "EncryptedPaperPackage"("examId", "centreId");

-- CreateIndex
CREATE UNIQUE INDEX "EncryptedPaperPackage_examId_centreId_packageVersion_key" ON "EncryptedPaperPackage"("examId", "centreId", "packageVersion");

-- CreateIndex
CREATE UNIQUE INDEX "PaperDistribution_packageId_key" ON "PaperDistribution"("packageId");

-- CreateIndex
CREATE INDEX "PaperDistribution_examId_status_idx" ON "PaperDistribution"("examId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PaperDistribution_examId_centreId_key" ON "PaperDistribution"("examId", "centreId");

-- CreateIndex
CREATE UNIQUE INDEX "ReleasePolicy_examId_key" ON "ReleasePolicy"("examId");

-- CreateIndex
CREATE INDEX "ReleaseApproval_examId_commitmentHash_idx" ON "ReleaseApproval"("examId", "commitmentHash");

-- CreateIndex
CREATE UNIQUE INDEX "ReleaseApproval_examId_trusteeId_commitmentHash_key" ON "ReleaseApproval"("examId", "trusteeId", "commitmentHash");

-- CreateIndex
CREATE UNIQUE INDEX "TrustedTimeAuthorization_examId_key" ON "TrustedTimeAuthorization"("examId");

-- CreateIndex
CREATE UNIQUE INDEX "ReleaseEnvelope_examId_centreId_key" ON "ReleaseEnvelope"("examId", "centreId");

-- CreateIndex
CREATE INDEX "ReleaseEvent_examId_createdAt_idx" ON "ReleaseEvent"("examId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CentreReleaseReceipt_examId_centreId_key" ON "CentreReleaseReceipt"("examId", "centreId");

-- CreateIndex
CREATE INDEX "SecurityIncident_status_severity_idx" ON "SecurityIncident"("status", "severity");

-- CreateIndex
CREATE INDEX "SecurityIncident_examId_idx" ON "SecurityIncident"("examId");

-- CreateIndex
CREATE INDEX "SecurityIncident_centreId_idx" ON "SecurityIncident"("centreId");

-- CreateIndex
CREATE INDEX "LeakCase_examId_idx" ON "LeakCase"("examId");

-- CreateIndex
CREATE UNIQUE INDEX "LeakEvidence_caseId_itemIndex_key" ON "LeakEvidence"("caseId", "itemIndex");

-- CreateIndex
CREATE INDEX "LeakMatch_caseId_idx" ON "LeakMatch"("caseId");

-- CreateIndex
CREATE INDEX "AttributionHypothesis_caseId_idx" ON "AttributionHypothesis"("caseId");

-- CreateIndex
CREATE INDEX "InvestigationReport_caseId_idx" ON "InvestigationReport"("caseId");

-- AddForeignKey
ALTER TABLE "CentreCredential" ADD CONSTRAINT "CentreCredential_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EncryptedPaperPackage" ADD CONSTRAINT "EncryptedPaperPackage_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EncryptedPaperPackage" ADD CONSTRAINT "EncryptedPaperPackage_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EncryptedPaperPackage" ADD CONSTRAINT "EncryptedPaperPackage_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "Paper"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperDistribution" ADD CONSTRAINT "PaperDistribution_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperDistribution" ADD CONSTRAINT "PaperDistribution_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaperDistribution" ADD CONSTRAINT "PaperDistribution_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "EncryptedPaperPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleasePolicy" ADD CONSTRAINT "ReleasePolicy_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseApproval" ADD CONSTRAINT "ReleaseApproval_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseApproval" ADD CONSTRAINT "ReleaseApproval_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "ReleasePolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseApproval" ADD CONSTRAINT "ReleaseApproval_trusteeId_fkey" FOREIGN KEY ("trusteeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrustedTimeAuthorization" ADD CONSTRAINT "TrustedTimeAuthorization_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseEnvelope" ADD CONSTRAINT "ReleaseEnvelope_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseEnvelope" ADD CONSTRAINT "ReleaseEnvelope_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseEnvelope" ADD CONSTRAINT "ReleaseEnvelope_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "EncryptedPaperPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReleaseEvent" ADD CONSTRAINT "ReleaseEvent_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreReleaseReceipt" ADD CONSTRAINT "CentreReleaseReceipt_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreReleaseReceipt" ADD CONSTRAINT "CentreReleaseReceipt_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreReleaseReceipt" ADD CONSTRAINT "CentreReleaseReceipt_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "EncryptedPaperPackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeakEvidence" ADD CONSTRAINT "LeakEvidence_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LeakCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeakMatch" ADD CONSTRAINT "LeakMatch_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LeakCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttributionHypothesis" ADD CONSTRAINT "AttributionHypothesis_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LeakCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestigationReport" ADD CONSTRAINT "InvestigationReport_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LeakCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

