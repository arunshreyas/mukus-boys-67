import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { createSecurityIncident } from "@/services/incidents/incident-service";
import { evaluateCandidateAttempt } from "@/services/evaluation/evaluator";
import {
  computeSyncBundleHash,
  type CentreSyncBundle,
} from "@/services/centre-runtime/local-lan-server";

export class SyncError extends Error {
  readonly status: 403 | 404 | 409 | 422;
  readonly code: string;

  constructor(status: 403 | 404 | 409 | 422, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Ingests an offline centre's local examination SyncBundle into Supabase after internet reconnects.
 * - Rejects tampered payloadHash and cross-centre bundles.
 * - Deduplicates repeated batchId uploads idempotently.
 * - Flags conflicts rather than silently overwriting existing finalized submissions.
 * - Evaluates accepted candidate attempts centrally (never on disconnected centre runtime).
 */
export async function ingestCentreSyncBundle(params: {
  examId: string;
  centreId: string;
  actorId: string;
  bundle: CentreSyncBundle;
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const { bundle } = params;

  if (bundle.examId !== params.examId || bundle.centreId !== params.centreId) {
    throw new SyncError(
      403,
      "SYNC_SCOPE_MISMATCH",
      "Sync bundle examId/centreId does not match authenticated centre"
    );
  }

  if (bundle.syncVersion !== "gp-centre-sync-v1" || bundle.attempts.length > 50) {
    throw new SyncError(422, "INVALID_SYNC_BATCH", "Unsupported sync version or seat count");
  }
  const { payloadHash, ...core } = bundle;
  const expectedHash = computeSyncBundleHash(core);
  if (expectedHash !== payloadHash) {
    await createSecurityIncident({
      incidentType: "SYNC_BUNDLE_TAMPER_DETECTED",
      severity: "CRITICAL",
      examId: params.examId,
      centreId: params.centreId,
      actorId: params.actorId,
      description: "Centre local runtime sync bundle failed SHA-256 payload integrity check",
    });
    throw new SyncError(
      422,
      "SYNC_PAYLOAD_HASH_MISMATCH",
      "Sync bundle payloadHash integrity check failed"
    );
  }

  // Idempotent duplicate batch check
  const existingBatch = await prisma.synchronisationRecord.findUnique({
    where: { batchId: bundle.batchId },
  });
  if (existingBatch) {
    if (existingBatch.examId !== params.examId || existingBatch.centreId !== params.centreId ||
        existingBatch.payloadHash !== payloadHash) {
      throw new SyncError(409, "SYNC_BATCH_ID_CONFLICT", "Batch ID is already associated with different data");
    }
    return {
      syncRecordId: existingBatch.id,
      batchId: existingBatch.batchId,
      duplicateBatch: true,
      status: existingBatch.status,
      acceptedCount: existingBatch.acceptedCount,
      duplicateCount: existingBatch.duplicateCount,
      conflictCount: existingBatch.conflictCount,
    };
  }

  const centrePaper = await prisma.paper.findUnique({
    where: { examId_centreId: { examId: params.examId, centreId: params.centreId } },
    select: { id: true },
  });
  if (!centrePaper) {
    throw new SyncError(404, "CENTRE_PAPER_NOT_FOUND", "Assigned centre paper not found");
  }

  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
    select: { id: true, releaseTime: true, startTime: true, endTime: true, durationMinutes: true },
  });
  if (!exam) {
    throw new SyncError(404, "EXAM_NOT_FOUND", "Examination not found");
  }

  const questions = await prisma.paperQuestion.findMany({
    where: { paperId: centrePaper.id },
    select: { questionId: true, questionVersion: true },
  });
  const versions = new Map(questions.map((question) => [question.questionId, question.questionVersion]));
  if (bundle.unlockReceipt) {
    const receiptPackage = await prisma.encryptedPaperPackage.findFirst({
      where: { id: bundle.unlockReceipt.packageId, examId: params.examId, centreId: params.centreId, paperId: centrePaper.id },
      select: { id: true },
    });
    const unlockedAt = Date.parse(bundle.unlockReceipt.unlockedAtIso);
    if (!receiptPackage || !Number.isFinite(unlockedAt) || unlockedAt < exam.releaseTime.getTime()) {
      throw new SyncError(422, "INVALID_RELEASE_RECEIPT", "Reported unlock does not match the assigned package and schedule");
    }
  } else if (bundle.attempts.length > 0) {
    throw new SyncError(422, "RELEASE_RECEIPT_REQUIRED", "Submitted attempts must include the reported package unlock");
  }

  let acceptedCount = 0;
  let duplicateCount = 0;
  let conflictCount = 0;
  const conflictDetails: Array<{ candidateId: string; reason: string }> = [];
  const syncedAttemptIdsForEval: string[] = [];

  for (const item of bundle.attempts) {
    const candidate = await prisma.examCandidate.findUnique({
      where: { id: item.candidateId },
      select: { id: true, examId: true, centreId: true, workstationId: true, seatNumber: true, rollNumber: true, eligibilityStatus: true },
    });
    if (!candidate || candidate.examId !== params.examId || candidate.centreId !== params.centreId) {
      conflictCount++;
      conflictDetails.push({
        candidateId: item.candidateId,
        reason: "CANDIDATE_NOT_IN_CENTRE_OR_EXAM",
      });
      continue;
    }

    if (item.examId !== params.examId || item.centreId !== params.centreId || item.paperId !== centrePaper.id ||
        candidate.workstationId !== item.workstationId || candidate.seatNumber !== item.seatNumber ||
        candidate.rollNumber !== item.rollNumber || candidate.eligibilityStatus !== "ELIGIBLE") {
      conflictCount++;
      conflictDetails.push({
        candidateId: item.candidateId,
        reason: "ASSIGNMENT_MISMATCH",
      });
      continue;
    }

    const started = Date.parse(item.startedAtIso);
    const deadline = Date.parse(item.deadlineIso);
    const submitted = Date.parse(item.submittedAtIso ?? "");
    const answerEntries = Object.entries(item.answers);
    const answerTimestampsValid = answerEntries.every(([, answer]) => {
      const answered = Date.parse(answer.answeredAtIso);
      return Number.isFinite(answered) && answered >= started && answered <= submitted;
    });
    if (!["SUBMITTED", "AUTO_SUBMITTED"].includes(item.attemptStatus) ||
        ![started, deadline, submitted].every(Number.isFinite) ||
        started < exam.startTime.getTime() || started >= exam.endTime.getTime() ||
        deadline !== Math.min(exam.endTime.getTime(), started + exam.durationMinutes * 60_000) ||
        submitted < started || submitted > deadline || !answerTimestampsValid ||
        item.questionOrderIds.length !== versions.size || new Set(item.questionOrderIds).size !== versions.size ||
        !item.questionOrderIds.every((id) => versions.has(id)) ||
        !answerEntries.every(([id, answer]) => id === answer.questionId && versions.get(id) === answer.questionVersion)) {
      conflictCount++;
      conflictDetails.push({ candidateId: item.candidateId, reason: "INVALID_SUBMISSION_CONTENT" });
      continue;
    }
    const submittedAt = new Date(submitted);

    const existingAttempt = await prisma.candidateAttempt.findUnique({
      where: { examId_candidateId: { examId: params.examId, candidateId: item.candidateId } },
      include: { answers: true, result: { select: { id: true } } },
    });

    if (existingAttempt) {
      const sameStamp =
        existingAttempt.submittedAt?.toISOString() === (submittedAt?.toISOString() ?? undefined);
      const sameAnswers = existingAttempt.answers.length === answerEntries.length && existingAttempt.answers.every((answer) => {
        const incoming = item.answers[answer.questionId];
        return incoming?.selectedOption === answer.selectedOption &&
          incoming.questionVersion === answer.questionVersion &&
          incoming.revision === answer.revision && incoming.markedForReview === answer.markedForReview &&
          incoming.answeredAtIso === answer.answeredAt.toISOString();
      });
      if (
        existingAttempt.originChannel === "LOCAL_RUNTIME_SYNC" &&
        sameStamp &&
        sameAnswers &&
        existingAttempt.workstationId === item.workstationId &&
        existingAttempt.startedAt?.getTime() === started &&
        existingAttempt.deadline?.getTime() === deadline &&
        JSON.stringify(existingAttempt.questionOrderJson) === JSON.stringify(item.questionOrderIds)
      ) {
        duplicateCount++;
        if (!existingAttempt.result && existingAttempt.syncStatus === "SYNCED") {
          syncedAttemptIdsForEval.push(existingAttempt.id);
        }
        continue;
      }

      // Conflict! Never silently overwrite existing attempt
      conflictCount++;
      const reason = `Conflicting attempt already present in central DB (existing=${existingAttempt.originChannel}, status=${existingAttempt.attemptStatus})`;
      conflictDetails.push({ candidateId: item.candidateId, reason });

      await prisma.candidateAttempt.update({
        where: { id: existingAttempt.id },
        data: {
          syncStatus: "CONFLICT_FLAGGED",
          conflictReason: reason,
        },
      });
      await createSecurityIncident({
        incidentType: "SYNC_SUBMISSION_CONFLICT",
        severity: "HIGH",
        examId: params.examId,
        centreId: params.centreId,
        actorId: params.actorId,
        description: reason,
      });
      continue;
    }

    const createdAttempt = await prisma.$transaction(async (tx) => {
      const att = await tx.candidateAttempt.create({
        data: {
          examId: params.examId,
          candidateId: item.candidateId,
          centreId: params.centreId,
          workstationId: item.workstationId,
          paperId: centrePaper.id,
          questionOrderJson: item.questionOrderIds,
          attemptStatus: item.attemptStatus,
          startedAt: new Date(item.startedAtIso),
          deadline: new Date(item.deadlineIso),
          lastSavedAt: item.lastSavedAtIso ? new Date(item.lastSavedAtIso) : null,
          submittedAt,
          submissionReason: item.submissionReason ?? "LOCAL_RUNTIME_SYNC",
          originChannel: "LOCAL_RUNTIME_SYNC",
          syncStatus: "SYNCED",
        },
      });

      if (answerEntries.length > 0) {
        await tx.candidateAnswer.createMany({
          data: answerEntries.map(([, a]) => ({
            attemptId: att.id,
            questionId: a.questionId,
            questionVersion: a.questionVersion,
            selectedOption: a.selectedOption,
            markedForReview: a.markedForReview,
            revision: a.revision,
            answeredAt: new Date(a.answeredAtIso),
          })),
        });
      }

      if (item.sessionEvents.length > 0) {
        await tx.candidateSessionEvent.createMany({
          data: item.sessionEvents.map((ev) => ({
            attemptId: att.id,
            eventType: ev.eventType,
            clientTimestamp: ev.clientTimestampIso ? new Date(ev.clientTimestampIso) : null,
            metadata: ev.metadata as object,
          })),
        });
      }

      await tx.examCandidate.update({
        where: { id: item.candidateId },
        data: {
          attendanceStatus: "PRESENT",
          verifiedAt: new Date(item.startedAtIso),
        },
      });

      await tx.workstation.updateMany({
        where: { id: item.workstationId, centreId: params.centreId },
        data: {
          operationalStatus: "SUBMITTED",
          currentExamId: params.examId,
        },
      });

      return att;
    });

    acceptedCount++;
    syncedAttemptIdsForEval.push(createdAttempt.id);
  }

  for (const attId of syncedAttemptIdsForEval) {
    await evaluateCandidateAttempt({
      attemptId: attId,
      actorId: params.actorId,
      requestId,
    });
  }

  if (bundle.unlockReceipt) {
    await prisma.centreReleaseReceipt.upsert({
      where: {
        examId_centreId: { examId: params.examId, centreId: params.centreId },
      },
      create: {
        examId: params.examId,
        centreId: params.centreId,
        packageId: bundle.unlockReceipt.packageId,
        channel: bundle.unlockReceipt.channel,
        decryptedAt: new Date(bundle.unlockReceipt.unlockedAtIso),
        verifiedOffline: bundle.unlockReceipt.verifiedOffline,
        printedCopies: 0,
      },
      update: {
        verifiedOffline: bundle.unlockReceipt.verifiedOffline,
        acknowledgedAt: new Date(),
      },
    });
  }

  const now = new Date();
  const runtimeStatus = conflictCount > 0 ? "CONFLICT" : "SYNCED";
  await prisma.centreExamRuntime.upsert({
    where: { examId_centreId: { examId: params.examId, centreId: params.centreId } },
    create: {
      examId: params.examId,
      centreId: params.centreId,
      runtimeMode: "LOCAL_LAN_RUNTIME",
      status: runtimeStatus,
      packageUnlockedAt: bundle.unlockReceipt ? new Date(bundle.unlockReceipt.unlockedAtIso) : null,
      releaseChannel: bundle.unlockReceipt?.channel ?? null,
      unlockedOffline: bundle.unlockReceipt?.verifiedOffline ?? false,
      lastLocalSyncAt: now,
      clockReferenceNote: bundle.clockReferenceNote,
    },
    update: {
      status: runtimeStatus,
      lastLocalSyncAt: now,
      clockReferenceNote: bundle.clockReferenceNote,
    },
  });

  const syncRecord = await prisma.synchronisationRecord.create({
    data: {
      examId: params.examId,
      centreId: params.centreId,
      batchId: bundle.batchId,
      status: conflictCount > 0 ? "CONFLICT_FLAGGED" : "VALIDATED",
      submittedCount: bundle.attempts.length,
      acceptedCount,
      duplicateCount,
      conflictCount,
      localAuditEventCount: bundle.localAuditEvents.length,
      payloadHash: bundle.payloadHash,
      summaryJson: {
        clockReferenceNote: bundle.clockReferenceNote,
        conflictDetails,
        reportedLocalEvents: bundle.localAuditEvents.map((event) => ({
          sequence: event.seq,
          timestamp: event.timestampIso,
          action: event.action,
          outcome: event.outcome,
          reasonCode: event.reasonCode ?? null,
        })),
        localAuditIntegrityCaveat:
          "Local centre audit logs originate from offline centre storage and carry weaker tamper guarantees than centrally hash-chained records.",
      },
      syncedBy: params.actorId,
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.actorId,
    actorRole: "CENTRE_OPERATOR",
    action: "CENTRE_LOCAL_RUNTIME_SYNCED",
    resourceType: "SynchronisationRecord",
    resourceId: syncRecord.id,
    outcome: conflictCount > 0 ? "DENIED" : "ALLOWED",
    metadata: {
      examId: params.examId,
      centreId: params.centreId,
      batchId: bundle.batchId,
      acceptedCount,
      duplicateCount,
      conflictCount,
      evaluatedCount: syncedAttemptIdsForEval.length,
      localAuditEventCount: bundle.localAuditEvents.length,
    },
  });

  return {
    syncRecordId: syncRecord.id,
    batchId: syncRecord.batchId,
    duplicateBatch: false,
    status: syncRecord.status,
    acceptedCount,
    duplicateCount,
    conflictCount,
    evaluatedCount: syncedAttemptIdsForEval.length,
    conflictDetails,
  };
}
