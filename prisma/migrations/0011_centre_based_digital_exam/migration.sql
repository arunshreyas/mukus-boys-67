-- CreateEnum
CREATE TYPE "WorkstationRegistrationStatus" AS ENUM ('REGISTERED', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "WorkstationOperationalStatus" AS ENUM ('READY', 'DISCONNECTED', 'AWAITING_CANDIDATE', 'CANDIDATE_VERIFIED', 'IN_PROGRESS', 'SUBMITTED', 'ERROR');

-- CreateEnum
CREATE TYPE "CandidateEligibilityStatus" AS ENUM ('ELIGIBLE', 'INELIGIBLE', 'WITHHELD');

-- CreateEnum
CREATE TYPE "CentreRuntimeStatus" AS ENUM ('UNINITIALIZED', 'PRE_STAGED', 'UNLOCKED', 'EXAM_ACTIVE', 'SYNC_PENDING', 'SYNCED', 'CONFLICT');

-- CreateEnum
CREATE TYPE "SyncRecordStatus" AS ENUM ('RECEIVED', 'VALIDATED', 'CONFLICT_FLAGGED', 'REJECTED');

-- AlterTable
ALTER TABLE "Centre" ADD COLUMN     "seatCount" INTEGER NOT NULL DEFAULT 50;

-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "seatsPerCentre" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "totalSeats" INTEGER NOT NULL DEFAULT 25000,
ALTER COLUMN "deliveryMode" SET DEFAULT 'DIGITAL';

-- CreateTable
CREATE TABLE "Workstation" (
    "id" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "seatNumber" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "credentialHash" TEXT NOT NULL,
    "credentialKeyId" TEXT NOT NULL,
    "credentialVersion" INTEGER NOT NULL DEFAULT 1,
    "registrationStatus" "WorkstationRegistrationStatus" NOT NULL DEFAULT 'REGISTERED',
    "operationalStatus" "WorkstationOperationalStatus" NOT NULL DEFAULT 'AWAITING_CANDIDATE',
    "localNetworkOnline" BOOLEAN NOT NULL DEFAULT true,
    "lastHeartbeat" TIMESTAMP(3),
    "currentExamId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Workstation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamCandidate" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "rollNumber" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "workstationId" TEXT,
    "seatNumber" INTEGER,
    "paperId" TEXT,
    "eligibilityStatus" "CandidateEligibilityStatus" NOT NULL DEFAULT 'ELIGIBLE',
    "attendanceStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "operatorConfirmedAt" TIMESTAMP(3),
    "operatorConfirmedBy" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "resultLookupCodeHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExamCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateAttempt" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "workstationId" TEXT NOT NULL,
    "paperId" TEXT,
    "questionOrderJson" JSONB,
    "attemptStatus" "AttemptStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "startedAt" TIMESTAMP(3),
    "deadline" TIMESTAMP(3),
    "lastSavedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "submissionReason" TEXT,
    "attemptVersion" INTEGER NOT NULL DEFAULT 1,
    "originChannel" TEXT NOT NULL DEFAULT 'ONLINE_DIRECT',
    "syncStatus" TEXT NOT NULL DEFAULT 'CENTRAL_LIVE',
    "conflictReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateAnswer" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "questionVersion" INTEGER NOT NULL DEFAULT 1,
    "selectedOption" TEXT NOT NULL,
    "markedForReview" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateSessionEvent" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "clientTimestamp" TIMESTAMP(3),
    "serverReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,
    "reviewStatus" TEXT NOT NULL DEFAULT 'UNREVIEWED',

    CONSTRAINT "CandidateSessionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateResult" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "paperId" TEXT,
    "score" INTEGER NOT NULL,
    "maxScore" INTEGER NOT NULL,
    "correctCount" INTEGER NOT NULL,
    "incorrectCount" INTEGER NOT NULL,
    "unansweredCount" INTEGER NOT NULL,
    "percentage" DOUBLE PRECISION NOT NULL,
    "publicationStatus" "ResultPublicationStatus" NOT NULL DEFAULT 'EVALUATED',
    "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateTopicPerformance" (
    "id" TEXT NOT NULL,
    "resultId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "questionsAttempted" INTEGER NOT NULL,
    "correctAnswers" INTEGER NOT NULL,
    "incorrectAnswers" INTEGER NOT NULL,
    "unansweredQuestions" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "maxScore" INTEGER NOT NULL,

    CONSTRAINT "CandidateTopicPerformance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreExamRuntime" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "runtimeMode" TEXT NOT NULL DEFAULT 'CENTRAL_ONLINE',
    "status" "CentreRuntimeStatus" NOT NULL DEFAULT 'UNINITIALIZED',
    "packageUnlockedAt" TIMESTAMP(3),
    "releaseChannel" "ReleaseChannel",
    "unlockedOffline" BOOLEAN NOT NULL DEFAULT false,
    "lastLocalSyncAt" TIMESTAMP(3),
    "localRuntimeVersion" TEXT,
    "clockReferenceNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentreExamRuntime_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SynchronisationRecord" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'LOCAL_TO_CENTRAL',
    "status" "SyncRecordStatus" NOT NULL DEFAULT 'RECEIVED',
    "submittedCount" INTEGER NOT NULL DEFAULT 0,
    "acceptedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "conflictCount" INTEGER NOT NULL DEFAULT 0,
    "localAuditEventCount" INTEGER NOT NULL DEFAULT 0,
    "payloadHash" TEXT NOT NULL,
    "summaryJson" JSONB,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "syncedBy" TEXT,

    CONSTRAINT "SynchronisationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Workstation_code_key" ON "Workstation"("code");

-- CreateIndex
CREATE INDEX "Workstation_centreId_operationalStatus_idx" ON "Workstation"("centreId", "operationalStatus");

-- CreateIndex
CREATE INDEX "Workstation_currentExamId_idx" ON "Workstation"("currentExamId");

-- CreateIndex
CREATE UNIQUE INDEX "Workstation_centreId_seatNumber_key" ON "Workstation"("centreId", "seatNumber");

-- CreateIndex
CREATE INDEX "ExamCandidate_examId_centreId_idx" ON "ExamCandidate"("examId", "centreId");

-- CreateIndex
CREATE INDEX "ExamCandidate_centreId_workstationId_idx" ON "ExamCandidate"("centreId", "workstationId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamCandidate_examId_rollNumber_key" ON "ExamCandidate"("examId", "rollNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ExamCandidate_examId_centreId_seatNumber_key" ON "ExamCandidate"("examId", "centreId", "seatNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ExamCandidate_examId_workstationId_key" ON "ExamCandidate"("examId", "workstationId");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateAttempt_candidateId_key" ON "CandidateAttempt"("candidateId");

-- CreateIndex
CREATE INDEX "CandidateAttempt_examId_centreId_attemptStatus_idx" ON "CandidateAttempt"("examId", "centreId", "attemptStatus");

-- CreateIndex
CREATE INDEX "CandidateAttempt_syncStatus_idx" ON "CandidateAttempt"("syncStatus");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateAttempt_examId_candidateId_key" ON "CandidateAttempt"("examId", "candidateId");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateAnswer_attemptId_questionId_key" ON "CandidateAnswer"("attemptId", "questionId");

-- CreateIndex
CREATE INDEX "CandidateSessionEvent_attemptId_serverReceivedAt_idx" ON "CandidateSessionEvent"("attemptId", "serverReceivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateResult_attemptId_key" ON "CandidateResult"("attemptId");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateResult_candidateId_key" ON "CandidateResult"("candidateId");

-- CreateIndex
CREATE INDEX "CandidateResult_examId_centreId_publicationStatus_idx" ON "CandidateResult"("examId", "centreId", "publicationStatus");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateResult_examId_candidateId_key" ON "CandidateResult"("examId", "candidateId");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateTopicPerformance_resultId_topicId_key" ON "CandidateTopicPerformance"("resultId", "topicId");

-- CreateIndex
CREATE INDEX "CentreExamRuntime_examId_status_idx" ON "CentreExamRuntime"("examId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CentreExamRuntime_examId_centreId_key" ON "CentreExamRuntime"("examId", "centreId");

-- CreateIndex
CREATE UNIQUE INDEX "SynchronisationRecord_batchId_key" ON "SynchronisationRecord"("batchId");

-- CreateIndex
CREATE INDEX "SynchronisationRecord_examId_centreId_idx" ON "SynchronisationRecord"("examId", "centreId");

-- AddForeignKey
ALTER TABLE "Workstation" ADD CONSTRAINT "Workstation_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Workstation" ADD CONSTRAINT "Workstation_currentExamId_fkey" FOREIGN KEY ("currentExamId") REFERENCES "Exam"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamCandidate" ADD CONSTRAINT "ExamCandidate_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamCandidate" ADD CONSTRAINT "ExamCandidate_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamCandidate" ADD CONSTRAINT "ExamCandidate_workstationId_fkey" FOREIGN KEY ("workstationId") REFERENCES "Workstation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamCandidate" ADD CONSTRAINT "ExamCandidate_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "Paper"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAttempt" ADD CONSTRAINT "CandidateAttempt_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAttempt" ADD CONSTRAINT "CandidateAttempt_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "ExamCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAttempt" ADD CONSTRAINT "CandidateAttempt_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAttempt" ADD CONSTRAINT "CandidateAttempt_workstationId_fkey" FOREIGN KEY ("workstationId") REFERENCES "Workstation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAttempt" ADD CONSTRAINT "CandidateAttempt_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "Paper"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAnswer" ADD CONSTRAINT "CandidateAnswer_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "CandidateAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAnswer" ADD CONSTRAINT "CandidateAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateSessionEvent" ADD CONSTRAINT "CandidateSessionEvent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "CandidateAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateResult" ADD CONSTRAINT "CandidateResult_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "CandidateAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateResult" ADD CONSTRAINT "CandidateResult_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "ExamCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateResult" ADD CONSTRAINT "CandidateResult_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateResult" ADD CONSTRAINT "CandidateResult_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateResult" ADD CONSTRAINT "CandidateResult_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "Paper"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateTopicPerformance" ADD CONSTRAINT "CandidateTopicPerformance_resultId_fkey" FOREIGN KEY ("resultId") REFERENCES "CandidateResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateTopicPerformance" ADD CONSTRAINT "CandidateTopicPerformance_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreExamRuntime" ADD CONSTRAINT "CentreExamRuntime_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreExamRuntime" ADD CONSTRAINT "CentreExamRuntime_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SynchronisationRecord" ADD CONSTRAINT "SynchronisationRecord_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SynchronisationRecord" ADD CONSTRAINT "SynchronisationRecord_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;
