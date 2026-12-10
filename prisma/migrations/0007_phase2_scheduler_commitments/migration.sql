-- AlterEnum ExamStatus
ALTER TYPE "ExamStatus" ADD VALUE IF NOT EXISTS 'SCHEDULED';
ALTER TYPE "ExamStatus" ADD VALUE IF NOT EXISTS 'VALIDATING';
ALTER TYPE "ExamStatus" ADD VALUE IF NOT EXISTS 'ENCRYPTED';
ALTER TYPE "ExamStatus" ADD VALUE IF NOT EXISTS 'IN_PROGRESS';
ALTER TYPE "ExamStatus" ADD VALUE IF NOT EXISTS 'FAILED';

-- CreateEnum
CREATE TYPE "ExamMode" AS ENUM ('DIGITAL', 'PHYSICAL');
CREATE TYPE "GenerationJobStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- AlterTable Exam
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "deliveryMode" "ExamMode" NOT NULL DEFAULT 'PHYSICAL';
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "registrationOpenAt" TIMESTAMP(3);
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "registrationCloseAt" TIMESTAMP(3);
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "generationStartAt" TIMESTAMP(3);
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "distributionDeadline" TIMESTAMP(3);
ALTER TABLE "Exam" ADD COLUMN IF NOT EXISTS "durationMinutes" INTEGER NOT NULL DEFAULT 180;

-- AlterTable FairnessReport
ALTER TABLE "FairnessReport" ADD COLUMN IF NOT EXISTS "standardDeviation" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "FairnessReport" ADD COLUMN IF NOT EXISTS "threshold" DOUBLE PRECISION NOT NULL DEFAULT 0.5;

-- CreateTable GenerationJob
CREATE TABLE IF NOT EXISTS "GenerationJob" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "status" "GenerationJobStatus" NOT NULL DEFAULT 'PENDING',
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "randomSeed" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "lockedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "generationRunId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GenerationJob_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GenerationJob_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "GenerationJob_status_scheduledFor_idx" ON "GenerationJob"("status", "scheduledFor");
CREATE INDEX IF NOT EXISTS "GenerationJob_examId_idx" ON "GenerationJob"("examId");

-- CreateTable AssignmentCommitment
CREATE TABLE IF NOT EXISTS "AssignmentCommitment" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "generationRunId" TEXT NOT NULL,
    "manifestVersion" TEXT NOT NULL,
    "manifestJson" JSONB NOT NULL,
    "commitmentHash" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "signingKeyId" TEXT NOT NULL,
    "publicKeyFingerprint" TEXT NOT NULL,
    "publicKeyPem" TEXT NOT NULL,
    "isDevKey" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssignmentCommitment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AssignmentCommitment_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "AssignmentCommitment_examId_key" ON "AssignmentCommitment"("examId");
