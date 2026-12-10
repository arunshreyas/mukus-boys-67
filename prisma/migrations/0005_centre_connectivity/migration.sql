-- CreateEnum
CREATE TYPE "ConnectivityStatus" AS ENUM ('ONLINE', 'OFFLINE', 'UNKNOWN');
CREATE TYPE "ConnectivitySource" AS ENUM ('HEARTBEAT', 'SIMULATION');

-- AlterTable Centre (preserving all 500 centres)
ALTER TABLE "Centre" RENAME COLUMN "lastHeartbeatAt" TO "lastHeartbeat";
ALTER TABLE "Centre" ADD COLUMN IF NOT EXISTS "connectivityStatus" "ConnectivityStatus" NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE "Centre" ADD COLUMN IF NOT EXISTS "connectivitySource" "ConnectivitySource";
ALTER TABLE "Centre" ADD COLUMN IF NOT EXISTS "connectivityUpdatedAt" TIMESTAMP(3);
ALTER TABLE "Centre" ADD COLUMN IF NOT EXISTS "offlineSince" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Centre_connectivityStatus_idx" ON "Centre"("connectivityStatus");

-- CreateTable ExamConnectivitySnapshot
CREATE TABLE IF NOT EXISTS "ExamConnectivitySnapshot" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "connectivityStatus" "ConnectivityStatus" NOT NULL,
    "connectivitySource" "ConnectivitySource",
    "lastHeartbeat" TIMESTAMP(3),
    "snapshotSeed" TEXT,
    "snapshotAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExamConnectivitySnapshot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExamConnectivitySnapshot_examId_fkey" FOREIGN KEY ("examId") REFERENCES "Exam"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ExamConnectivitySnapshot_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ExamConnectivitySnapshot_examId_snapshotAt_idx" ON "ExamConnectivitySnapshot"("examId", "snapshotAt");
CREATE INDEX IF NOT EXISTS "ExamConnectivitySnapshot_centreId_idx" ON "ExamConnectivitySnapshot"("centreId");
