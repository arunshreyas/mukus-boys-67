-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('REGISTERED', 'CONFIRMED', 'ALLOCATED', 'CANCELLED', 'ATTENDED', 'ABSENT', 'COMPLETED');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ResultEvaluationSource" AS ENUM ('DIGITAL_AUTO', 'CENTRE_SUBMITTED_TOTAL', 'CENTRE_SUBMITTED_RESPONSES');

-- CreateEnum
CREATE TYPE "ResultPublicationStatus" AS ENUM ('PENDING_EVALUATION', 'EVALUATED', 'PENDING_REVIEW', 'APPROVED', 'PUBLISHED', 'WITHHELD');

-- DropIndex
DROP INDEX "ExamEnrollment_examId_idx";

-- DropIndex
DROP INDEX "ExamAttempt_examId_idx";

-- DropIndex
DROP INDEX "ExamResult_studentId_examId_idx";

-- AlterTable
ALTER TABLE "Centre" ADD COLUMN     "capacity" INTEGER NOT NULL DEFAULT 300,
ADD COLUMN     "reserveCopiesPolicy" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StudentProfile" ADD COLUMN     "academicGrade" TEXT,
ADD COLUMN     "profileCompleted" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ExamEnrollment" ADD COLUMN     "admissionRef" TEXT,
ADD COLUMN     "allocatedAt" TIMESTAMP(3),
ADD COLUMN     "attendanceStatus" TEXT,
ADD COLUMN     "attendedAt" TIMESTAMP(3),
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "deliveryMode" "ExamMode" NOT NULL DEFAULT 'DIGITAL',
ADD COLUMN     "enrollmentStatus" "EnrollmentStatus" NOT NULL DEFAULT 'REGISTERED',
ADD COLUMN     "paperId" TEXT;

-- AlterTable
ALTER TABLE "ExamAttempt" ADD COLUMN     "attemptStatus" "AttemptStatus" NOT NULL DEFAULT 'NOT_STARTED',
ADD COLUMN     "attemptVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "enrollmentId" TEXT,
ADD COLUMN     "lastSavedAt" TIMESTAMP(3),
ADD COLUMN     "submissionReason" TEXT;

-- AlterTable
ALTER TABLE "StudentAnswer" ADD COLUMN     "markedForReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "questionVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "ExamResult" ADD COLUMN     "correctCount" INTEGER,
ADD COLUMN     "enrollmentId" TEXT,
ADD COLUMN     "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "evaluationSource" "ResultEvaluationSource" NOT NULL DEFAULT 'DIGITAL_AUTO',
ADD COLUMN     "evaluationVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "incorrectCount" INTEGER,
ADD COLUMN     "paperId" TEXT,
ADD COLUMN     "percentage" DOUBLE PRECISION,
ADD COLUMN     "publicationStatus" "ResultPublicationStatus" NOT NULL DEFAULT 'EVALUATED',
ADD COLUMN     "unansweredCount" INTEGER,
ALTER COLUMN "attemptId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ExamSessionEvent" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "clientTimestamp" TIMESTAMP(3),
    "serverReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,
    "reviewStatus" TEXT NOT NULL DEFAULT 'UNREVIEWED',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "ExamSessionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TopicPerformance" (
    "id" TEXT NOT NULL,
    "resultId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "questionsAttempted" INTEGER NOT NULL,
    "correctAnswers" INTEGER NOT NULL,
    "incorrectAnswers" INTEGER NOT NULL,
    "unansweredQuestions" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "maxScore" INTEGER NOT NULL,

    CONSTRAINT "TopicPerformance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PhysicalResultBatch" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validationStatus" TEXT NOT NULL,
    "processingStatus" TEXT NOT NULL,
    "resultCount" INTEGER NOT NULL DEFAULT 0,
    "validationErrors" JSONB,
    "reviewStatus" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',

    CONSTRAINT "PhysicalResultBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResultPublication" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "publishedBy" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ResultPublication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExamSessionEvent_attemptId_serverReceivedAt_idx" ON "ExamSessionEvent"("attemptId", "serverReceivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TopicPerformance_resultId_topicId_key" ON "TopicPerformance"("resultId", "topicId");

-- CreateIndex
CREATE INDEX "PhysicalResultBatch_examId_centreId_idx" ON "PhysicalResultBatch"("examId", "centreId");

-- CreateIndex
CREATE INDEX "ResultPublication_examId_version_idx" ON "ResultPublication"("examId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ExamEnrollment_admissionRef_key" ON "ExamEnrollment"("admissionRef");

-- CreateIndex
CREATE INDEX "ExamEnrollment_examId_deliveryMode_enrollmentStatus_idx" ON "ExamEnrollment"("examId", "deliveryMode", "enrollmentStatus");

-- CreateIndex
CREATE INDEX "ExamEnrollment_centreId_idx" ON "ExamEnrollment"("centreId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamAttempt_enrollmentId_key" ON "ExamAttempt"("enrollmentId");

-- CreateIndex
CREATE INDEX "ExamAttempt_examId_attemptStatus_idx" ON "ExamAttempt"("examId", "attemptStatus");

-- CreateIndex
CREATE UNIQUE INDEX "ExamResult_enrollmentId_key" ON "ExamResult"("enrollmentId");

-- CreateIndex
CREATE INDEX "ExamResult_studentId_publicationStatus_idx" ON "ExamResult"("studentId", "publicationStatus");

-- CreateIndex
CREATE INDEX "ExamResult_examId_publicationStatus_idx" ON "ExamResult"("examId", "publicationStatus");

-- CreateIndex
CREATE UNIQUE INDEX "ExamResult_studentId_examId_key" ON "ExamResult"("studentId", "examId");

-- AddForeignKey
ALTER TABLE "ExamEnrollment" ADD CONSTRAINT "ExamEnrollment_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "Paper"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamAttempt" ADD CONSTRAINT "ExamAttempt_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "ExamEnrollment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamResult" ADD CONSTRAINT "ExamResult_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "ExamEnrollment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamResult" ADD CONSTRAINT "ExamResult_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "Paper"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamSessionEvent" ADD CONSTRAINT "ExamSessionEvent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "ExamAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicPerformance" ADD CONSTRAINT "TopicPerformance_resultId_fkey" FOREIGN KEY ("resultId") REFERENCES "ExamResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicPerformance" ADD CONSTRAINT "TopicPerformance_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhysicalResultBatch" ADD CONSTRAINT "PhysicalResultBatch_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PhysicalResultBatch" ADD CONSTRAINT "PhysicalResultBatch_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResultPublication" ADD CONSTRAINT "ResultPublication_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

