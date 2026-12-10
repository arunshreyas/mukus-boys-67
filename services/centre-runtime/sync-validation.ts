import { z } from "zod";

const identifier = z.string().min(1).max(128);
const date = z.iso.datetime();
const answer = z.object({
  questionId: identifier,
  questionVersion: z.number().int().positive(),
  selectedOption: z.string().max(64),
  markedForReview: z.boolean(),
  revision: z.number().int().positive(),
  answeredAtIso: date,
}).strict();

const attempt = z.object({
  localAttemptId: identifier,
  examId: identifier,
  candidateId: identifier,
  rollNumber: identifier,
  centreId: identifier,
  workstationId: identifier,
  workstationCode: identifier,
  seatNumber: z.number().int().min(1).max(50),
  paperId: identifier,
  questionOrderIds: z.array(identifier).max(90),
  attemptStatus: z.enum(["SUBMITTED", "AUTO_SUBMITTED"]),
  startedAtIso: date,
  deadlineIso: date,
  lastSavedAtIso: date.nullable(),
  submittedAtIso: date,
  submissionReason: z.string().max(128).nullable(),
  answers: z.record(identifier, answer),
  sessionEvents: z.array(z.object({
    eventType: identifier,
    clientTimestampIso: date.nullable(),
    serverReceivedAtIso: date,
    metadata: z.record(z.string(), z.unknown()),
  }).strict()).max(1_000),
}).strict();

export const centreSyncSchema = z.object({
  syncVersion: z.literal("gp-centre-sync-v1"),
  batchId: identifier,
  examId: identifier,
  centreId: identifier,
  centreCode: identifier,
  exportedAtIso: date,
  clockReferenceNote: z.string().max(500),
  unlockReceipt: z.object({
    unlockedAtIso: date,
    channel: z.enum(["ONLINE_API", "OFFLINE_SMS_COMPACT"]),
    packageId: identifier,
    verifiedOffline: z.boolean(),
  }).strict().nullable(),
  attempts: z.array(attempt).max(50),
  localAuditEvents: z.array(z.object({
    seq: z.number().int().positive(),
    timestampIso: date,
    action: identifier,
    outcome: z.enum(["ALLOWED", "DENIED"]),
    actorId: identifier,
    reasonCode: identifier.optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    integrityCaveat: z.literal("LOCAL_CENTRE_LOG_UNANCHORED_UNTIL_CENTRAL_SYNC"),
  }).strict()).max(20_000),
  payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
