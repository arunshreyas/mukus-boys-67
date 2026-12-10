-- CreateEnum
CREATE TYPE "ExamStatus" AS ENUM ('DRAFT', 'GENERATING', 'GENERATED', 'VALIDATED', 'FROZEN', 'DISTRIBUTED', 'RELEASED', 'CLOSED', 'CANCELLED');
CREATE TYPE "GenerationRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable Exam
CREATE TABLE IF NOT EXISTS "Exam" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "releaseTime" TIMESTAMP(3) NOT NULL,
    "status" "ExamStatus" NOT NULL DEFAULT 'DRAFT',
    "questionCount" INTEGER NOT NULL DEFAULT 90,
    "questionsPerTopic" INTEGER NOT NULL DEFAULT 9,
    "maxQuestionsPerSetter" INTEGER NOT NULL DEFAULT 6,
    "fairnessThreshold" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "requiredTrusteeApprovals" INTEGER NOT NULL DEFAULT 3,
    "createdBy" TEXT NOT NULL,
    "activeGenerationRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "frozenAt" TIMESTAMP(3),

    CONSTRAINT "Exam_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Exam_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "Exam_status_idx" ON "Exam"("status");
CREATE INDEX IF NOT EXISTS "Exam_createdBy_idx" ON "Exam"("createdBy");

-- CreateTable ExamCentre
CREATE TABLE IF NOT EXISTS "ExamCentre" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "assignmentStatus" TEXT NOT NULL DEFAULT 'ASSIGNED',

    CONSTRAINT "ExamCentre_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExamCentre_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamCentre_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ExamCentre_examId_centreId_key" ON "ExamCentre"("examId", "centreId");
CREATE INDEX IF NOT EXISTS "ExamCentre_centreId_idx" ON "ExamCentre"("centreId");

-- CreateTable Paper
CREATE TABLE IF NOT EXISTS "Paper" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "setName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'GENERATED',
    "questionSetHash" TEXT NOT NULL,
    "expectedScoreNegativeOne" DOUBLE PRECISION NOT NULL,
    "expectedScoreZero" DOUBLE PRECISION NOT NULL,
    "expectedScorePositiveOne" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Paper_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Paper_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Paper_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "Paper_examId_centreId_key" ON "Paper"("examId", "centreId");
CREATE INDEX IF NOT EXISTS "Paper_examId_questionSetHash_idx" ON "Paper"("examId", "questionSetHash");

-- CreateTable PaperQuestion
CREATE TABLE IF NOT EXISTS "PaperQuestion" (
    "id" TEXT NOT NULL,
    "paperId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "questionVersion" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "PaperQuestion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PaperQuestion_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "Paper"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PaperQuestion_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PaperQuestion_paperId_questionId_key" ON "PaperQuestion"("paperId", "questionId");
CREATE UNIQUE INDEX IF NOT EXISTS "PaperQuestion_paperId_position_key" ON "PaperQuestion"("paperId", "position");
CREATE INDEX IF NOT EXISTS "PaperQuestion_questionId_idx" ON "PaperQuestion"("questionId");

-- CreateTable GenerationRun
CREATE TABLE IF NOT EXISTS "GenerationRun" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "status" "GenerationRunStatus" NOT NULL DEFAULT 'RUNNING',
    "algorithmVersion" TEXT NOT NULL,
    "randomSeed" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "generatedPaperCount" INTEGER NOT NULL DEFAULT 0,
    "optimisationIterations" INTEGER NOT NULL DEFAULT 0,
    "failureReason" TEXT,

    CONSTRAINT "GenerationRun_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GenerationRun_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "GenerationRun_examId_status_idx" ON "GenerationRun"("examId", "status");

-- CreateTable FairnessReport
CREATE TABLE IF NOT EXISTS "FairnessReport" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "generationRunId" TEXT NOT NULL,
    "abilityLevel" INTEGER NOT NULL,
    "minimumExpectedScore" DOUBLE PRECISION NOT NULL,
    "maximumExpectedScore" DOUBLE PRECISION NOT NULL,
    "meanExpectedScore" DOUBLE PRECISION NOT NULL,
    "scoreSpread" DOUBLE PRECISION NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FairnessReport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FairnessReport_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FairnessReport_generationRunId_fkey" FOREIGN KEY ("generationRunId") REFERENCES "GenerationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "FairnessReport_generationRunId_abilityLevel_key" ON "FairnessReport"("generationRunId", "abilityLevel");
CREATE INDEX IF NOT EXISTS "FairnessReport_examId_idx" ON "FairnessReport"("examId");
