-- CreateTable
CREATE TABLE "ApiRequestLog" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "outcome" TEXT NOT NULL,
    "reasonCode" TEXT,
    "examId" TEXT,
    "centreId" TEXT,

    CONSTRAINT "ApiRequestLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApiRequestLog_timestamp_idx" ON "ApiRequestLog"("timestamp");

-- CreateIndex
CREATE INDEX "ApiRequestLog_method_statusCode_idx" ON "ApiRequestLog"("method", "statusCode");

-- CreateIndex
CREATE INDEX "ApiRequestLog_outcome_idx" ON "ApiRequestLog"("outcome");

-- CreateIndex
CREATE INDEX "ApiRequestLog_actorId_idx" ON "ApiRequestLog"("actorId");

