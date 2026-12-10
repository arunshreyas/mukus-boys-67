-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'SETTER', 'TRUSTEE', 'CENTRE_OPERATOR', 'INVESTIGATOR', 'STUDENT');

-- CreateEnum
CREATE TYPE "ValidationStatus" AS ENUM ('VALID', 'REJECTED', 'DUPLICATE', 'UNSUPPORTED', 'FROZEN');

-- CreateEnum
CREATE TYPE "ImportBatchStatus" AS ENUM ('RUNNING', 'COMPLETED', 'DRY_RUN', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "clerkId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "isSynthetic" BOOLEAN NOT NULL DEFAULT false,
    "centreId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Topic" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "targetCount" INTEGER NOT NULL DEFAULT 300,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Topic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "sourceRepo" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "seed" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "totalScanned" INTEGER NOT NULL DEFAULT 0,
    "acceptedCount" INTEGER NOT NULL DEFAULT 0,
    "rejectedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "unsupportedCount" INTEGER NOT NULL DEFAULT 0,
    "shortageReport" JSONB,
    "rejectionSummary" JSONB,
    "status" "ImportBatchStatus" NOT NULL DEFAULT 'RUNNING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT,
    "sourceRepo" TEXT NOT NULL,
    "encryptedContent" JSONB NOT NULL,
    "encryptedAnswerKey" JSONB NOT NULL,
    "subject" TEXT NOT NULL,
    "originalChapter" TEXT NOT NULL,
    "originalExam" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "setterId" TEXT NOT NULL,
    "difficulty" DOUBLE PRECISION NOT NULL,
    "difficultyProvenance" TEXT NOT NULL,
    "setterProvenance" TEXT NOT NULL,
    "contentFingerprint" TEXT NOT NULL,
    "contentFormats" TEXT[],
    "hasImages" BOOLEAN NOT NULL DEFAULT false,
    "hasMathML" BOOLEAN NOT NULL DEFAULT false,
    "hasHtml" BOOLEAN NOT NULL DEFAULT false,
    "importBatchId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "validationStatus" "ValidationStatus" NOT NULL DEFAULT 'VALID',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionAsset" (
    "id" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "storagePath" TEXT NOT NULL,
    "sourceUrlHash" TEXT NOT NULL,
    "sourceHost" TEXT NOT NULL,
    "licenceStatus" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionAssetLink" (
    "questionId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,

    CONSTRAINT "QuestionAssetLink_pkey" PRIMARY KEY ("questionId","assetId")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "action" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT,
    "outcome" TEXT NOT NULL,
    "reasonCode" TEXT,
    "metadata" JSONB,
    "previousHash" TEXT NOT NULL,
    "entryHash" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_clerkId_key" ON "User"("clerkId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE UNIQUE INDEX "Topic_code_key" ON "Topic"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Topic_name_key" ON "Topic"("name");

-- CreateIndex
CREATE INDEX "ImportBatch_createdAt_idx" ON "ImportBatch"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Question_contentFingerprint_key" ON "Question"("contentFingerprint");

-- CreateIndex
CREATE INDEX "Question_topicId_idx" ON "Question"("topicId");

-- CreateIndex
CREATE INDEX "Question_setterId_idx" ON "Question"("setterId");

-- CreateIndex
CREATE INDEX "Question_importBatchId_idx" ON "Question"("importBatchId");

-- CreateIndex
CREATE INDEX "Question_subject_originalChapter_idx" ON "Question"("subject", "originalChapter");

-- CreateIndex
CREATE INDEX "Question_validationStatus_idx" ON "Question"("validationStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Question_sourceRepo_sourceId_key" ON "Question"("sourceRepo", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionAsset_sha256_key" ON "QuestionAsset"("sha256");

-- CreateIndex
CREATE INDEX "AuditLog_timestamp_idx" ON "AuditLog"("timestamp");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_idx" ON "AuditLog"("actorId");

-- CreateIndex
CREATE INDEX "AuditLog_action_idx" ON "AuditLog"("action");

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_setterId_fkey" FOREIGN KEY ("setterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionAssetLink" ADD CONSTRAINT "QuestionAssetLink_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionAssetLink" ADD CONSTRAINT "QuestionAssetLink_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "QuestionAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

