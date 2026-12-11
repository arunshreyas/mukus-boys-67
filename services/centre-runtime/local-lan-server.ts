import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { decryptPaperPackageWithCentreKey, verifyEncryptedPackageIntegrity, type PlaintextExamPaperPayload } from "@/services/crypto/paper-package";
import { verifyCompactReleasePayload } from "@/services/release/compact-payload";
import { verifyWorkstationSecret } from "@/services/workstations/workstation-service";
import {
  buildShuffledQuestionOrder,
  signWorkstationSessionToken,
  TerminalError,
  verifyWorkstationSessionToken,
} from "@/services/terminal/terminal-engine";
import { ALLOWED_SESSION_EVENTS, computeAuthoritativeDeadline } from "@/services/attempts/attempt-engine";

export interface CentrePreDistributionBundle {
  bundleVersion: string;
  exportedAtIso: string;
  exam: {
    id: string;
    name: string;
    releaseTimeIso: string;
    startTimeIso: string;
    endTimeIso: string;
    durationMinutes: number;
    questionCount: number;
    instructions?: string;
    status: string;
  };
  centre: {
    id: string;
    code: string;
    name: string;
    registeredLocation: string;
    keyVersion: number;
  };
  encryptedPackage: {
    id: string;
    examId: string;
    centreId: string;
    paperId: string;
    packageVersion: number;
    algorithm: string;
    protocolVersion: string;
    ephemeralPublicKeyPem: string;
    ivBase64: string;
    authTagBase64: string;
    aad: string;
    ciphertextBase64: string;
    ciphertextSha256: string;
    manifestJson: unknown;
    manifestHash: string;
    manifestSignature: string;
    signingKeyId?: string;
    publicKeyFingerprint: string;
    commitmentHash: string;
  };
  workstations: Array<{
    id: string;
    code: string;
    seatNumber: number;
    credentialHash: string;
    credentialKeyId: string;
    credentialVersion: number;
    registrationStatus: string;
  }>;
  candidates: Array<{
    id: string;
    rollNumber: string;
    fullName: string;
    seatNumber: number | null;
    workstationId: string | null;
    paperId: string | null;
    eligibilityStatus: string;
    attendanceStatus: string;
    operatorConfirmedAt: string | null;
  }>;
}

export interface LocalAnswerState {
  questionId: string;
  questionVersion: number;
  selectedOption: string;
  markedForReview: boolean;
  revision: number;
  answeredAtIso: string;
}

export interface LocalAttemptState {
  localAttemptId: string;
  examId: string;
  candidateId: string;
  rollNumber: string;
  centreId: string;
  workstationId: string;
  workstationCode: string;
  seatNumber: number;
  paperId: string;
  questionOrderIds: string[];
  attemptStatus: "IN_PROGRESS" | "SUBMITTED" | "AUTO_SUBMITTED";
  startedAtIso: string;
  deadlineIso: string;
  lastSavedAtIso: string | null;
  submittedAtIso: string | null;
  submissionReason: string | null;
  answers: Record<string, LocalAnswerState>;
  sessionEvents: Array<{
    eventType: string;
    clientTimestampIso: string | null;
    serverReceivedAtIso: string;
    metadata: Record<string, unknown>;
  }>;
}

export interface LocalAuditEvent {
  seq: number;
  timestampIso: string;
  action: string;
  outcome: "ALLOWED" | "DENIED";
  actorId: string;
  reasonCode?: string;
  metadata?: Record<string, unknown>;
  integrityCaveat: "LOCAL_CENTRE_LOG_UNANCHORED_UNTIL_CENTRAL_SYNC";
}

interface PersistedRuntimeState {
  bundle: CentrePreDistributionBundle;
  unlockedAtIso: string | null;
  releaseChannel: "ONLINE_API" | "OFFLINE_SMS_COMPACT" | null;
  compactReleasePayloadUsed: string | null;
  centrePrivateKeyPemInProcessOnly: string | null; // Kept in memory normally; null on disk
  wrappedUnlockKeyRecord?: { iv: string; tag: string; data: string } | null;
  workstationStatuses: Record<string, string>;
  candidateAttendance: Record<string, { attendanceStatus: string; operatorConfirmedAt: string | null }>;
  candidateSeats: Record<string, { seatNumber: number; workstationId: string }>;
  attemptsByCandidate: Record<string, LocalAttemptState>;
  auditEvents: LocalAuditEvent[];
  clockReferenceNote: string;
  lastClockIso?: string;
  pendingSync?: CentreSyncBundle;
  syncReceipt?: { batchId: string; status: string };
}

export interface CentreSyncBundle {
  syncVersion: "gp-centre-sync-v1";
  batchId: string;
  examId: string;
  centreId: string;
  centreCode: string;
  exportedAtIso: string;
  clockReferenceNote: string;
  unlockReceipt: {
    unlockedAtIso: string;
    channel: "ONLINE_API" | "OFFLINE_SMS_COMPACT";
    packageId: string;
    verifiedOffline: boolean;
  } | null;
  attempts: LocalAttemptState[];
  localAuditEvents: LocalAuditEvent[];
  payloadHash: string;
}

/**
 * Real Local Centre Examination Runtime serving up to 50 workstations over LAN
 * during external internet disconnection without touching PostgreSQL or Clerk.
 */
export class LocalCentreRuntimeEngine {
  private state: PersistedRuntimeState;
  private decryptedPaper: PlaintextExamPaperPayload | null = null;
  private readonly stateFilePath: string | null;
  private readonly nowProvider: () => Date;
  private readonly sessionSecret: string;
  private readonly packageSigningPublicKeyPem?: string;

  constructor(params: {
    bundle: CentrePreDistributionBundle;
    stateFilePath?: string;
    nowProvider?: () => Date;
    sessionSecret?: string;
    packageSigningPublicKeyPem?: string;
  }) {
    this.sessionSecret = params.sessionSecret ?? crypto.randomBytes(32).toString("hex");
    this.packageSigningPublicKeyPem = params.packageSigningPublicKeyPem;
    this.stateFilePath = params.stateFilePath ?? null;
    this.nowProvider = params.nowProvider ?? (() => new Date());

    if (this.stateFilePath && fs.existsSync(this.stateFilePath)) {
      const raw = fs.readFileSync(this.stateFilePath, "utf8");
      this.state = JSON.parse(raw) as PersistedRuntimeState;
      if (this.state.bundle.exam.id !== params.bundle.exam.id ||
          this.state.bundle.centre.id !== params.bundle.centre.id ||
          this.state.bundle.encryptedPackage.id !== params.bundle.encryptedPackage.id ||
          this.state.bundle.encryptedPackage.manifestHash !== params.bundle.encryptedPackage.manifestHash) {
        throw new Error("Runtime state belongs to a different examination package");
      }
      this.state.centrePrivateKeyPemInProcessOnly = null;
    } else {
      const wsStatuses: Record<string, string> = {};
      for (const w of params.bundle.workstations) {
        wsStatuses[w.id] = "AWAITING_CANDIDATE";
      }
      const candAttendance: Record<string, { attendanceStatus: string; operatorConfirmedAt: string | null }> = {};
      const candSeats: Record<string, { seatNumber: number; workstationId: string }> = {};
      for (const c of params.bundle.candidates) {
        candAttendance[c.id] = {
          attendanceStatus: c.attendanceStatus,
          operatorConfirmedAt: c.operatorConfirmedAt,
        };
        if (c.seatNumber && c.workstationId) {
          candSeats[c.id] = { seatNumber: c.seatNumber, workstationId: c.workstationId };
        }
      }
      this.state = {
        bundle: params.bundle,
        unlockedAtIso: null,
        releaseChannel: null,
        compactReleasePayloadUsed: null,
        centrePrivateKeyPemInProcessOnly: null,
        workstationStatuses: wsStatuses,
        candidateAttendance: candAttendance,
        candidateSeats: candSeats,
        attemptsByCandidate: {},
        auditEvents: [],
        clockReferenceNote:
          "CENTRE_LOCAL_OS_CLOCK_NO_EXTERNAL_NTP: Offline timing uses supervised centre runtime OS clock; browser clocks are ignored.",
      };
      this.persistAtomic();
    }
  }

  private now(): Date {
    const now = this.nowProvider();
    const previous = this.state.lastClockIso ? Date.parse(this.state.lastClockIso) : 0;
    if (now.getTime() < previous) {
      throw new TerminalError(409, "LOCAL_CLOCK_ROLLBACK", "Centre clock moved backward. Ask the operator to restore the supervised clock.");
    }
    this.state.lastClockIso = now.toISOString();
    return now;
  }

  recoverReleasedPaper(centrePrivateKeyPem: string): void {
    const compactPayload = this.state.compactReleasePayloadUsed;
    const channel = this.state.releaseChannel;
    if (compactPayload && channel) {
      this.unlockWithReleasePayload({ compactPayload, centrePrivateKeyPem, channel });
    }
  }

  private persistAtomic(): void {
    if (!this.stateFilePath) return;
    const dir = path.dirname(this.stateFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const serializable: PersistedRuntimeState = {
      ...this.state,
      centrePrivateKeyPemInProcessOnly: null, // NEVER persist private key in state JSON
    };
    const tmp = `${this.stateFilePath}.tmp.${process.pid}`;
    const fd = fs.openSync(tmp, "w", 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(serializable), "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.stateFilePath);
  }

  private appendAudit(
    action: string,
    outcome: "ALLOWED" | "DENIED",
    actorId: string,
    reasonCode?: string,
    metadata?: Record<string, unknown>
  ) {
    this.state.auditEvents.push({
      seq: this.state.auditEvents.length + 1,
      timestampIso: this.now().toISOString(),
      action,
      outcome,
      actorId,
      reasonCode,
      metadata,
      integrityCaveat: "LOCAL_CENTRE_LOG_UNANCHORED_UNTIL_CENTRAL_SYNC",
    });
  }

  getHealth() {
    const now = this.now();
    const startMs = new Date(this.state.bundle.exam.startTimeIso).getTime();
    const endMs = new Date(this.state.bundle.exam.endTimeIso).getTime();
    return {
      examId: this.state.bundle.exam.id,
      examName: this.state.bundle.exam.name,
      centreId: this.state.bundle.centre.id,
      centreCode: this.state.bundle.centre.code,
      centreName: this.state.bundle.centre.name,
      unlocked: Boolean(this.decryptedPaper),
      unlockedAtIso: this.state.unlockedAtIso,
      releaseChannel: this.state.releaseChannel,
      withinExamWindow: now.getTime() >= startMs && now.getTime() < endMs,
      serverTimeIso: now.toISOString(),
      startTimeIso: this.state.bundle.exam.startTimeIso,
      endTimeIso: this.state.bundle.exam.endTimeIso,
      workstationCount: this.state.bundle.workstations.length,
      candidateCount: this.state.bundle.candidates.length,
      submittedAttempts: Object.values(this.state.attemptsByCandidate).filter(
        (a) => a.attemptStatus === "SUBMITTED" || a.attemptStatus === "AUTO_SUBMITTED"
      ).length,
      clockReferenceNote: this.state.clockReferenceNote,
      syncStatus: this.state.syncReceipt?.status ?? (this.state.pendingSync ? "PENDING" : null),
    };
  }

  /**
   * Verifies compact release token (<=200 bytes) + decrypts ONLY this centre's 90-question paper in memory.
   * Workstations NEVER receive the centre private key or answer keys.
   */
  unlockWithReleasePayload(params: {
    compactPayload: string;
    centrePrivateKeyPem: string;
    channel?: "ONLINE_API" | "OFFLINE_SMS_COMPACT";
    releaseAuthorityPublicKeyPem?: string;
  }) {
    const now = this.now();
    if (now.getTime() < Date.parse(this.state.bundle.exam.releaseTimeIso)) {
      throw new TerminalError(403, "BEFORE_RELEASE_TIME", "The centre runtime clock is before the scheduled release time");
    }
    const pkg = this.state.bundle.encryptedPackage;
    if (pkg.examId !== this.state.bundle.exam.id || pkg.centreId !== this.state.bundle.centre.id) {
      throw new TerminalError(403, "PACKAGE_SCOPE_MISMATCH", "Package belongs to another exam or centre");
    }
    const integrity = verifyEncryptedPackageIntegrity(pkg, this.packageSigningPublicKeyPem);
    if (!integrity.valid) {
      throw new TerminalError(422, integrity.reason ?? "INVALID_PACKAGE", "Package signature or contents did not verify");
    }
    const manifestObj =
      pkg.manifestJson && typeof pkg.manifestJson === "object"
        ? (pkg.manifestJson as { releaseAuthorityPublicKeyPem?: string })
        : null;
    const pubPem =
      params.releaseAuthorityPublicKeyPem ??
      manifestObj?.releaseAuthorityPublicKeyPem;
    if (!pubPem) {
      throw new TerminalError(422, "MISSING_AUTHORITY_KEY", "Pinned release authority key missing in bundle");
    }

    const verified = verifyCompactReleasePayload({
      payload: params.compactPayload,
      examId: this.state.bundle.exam.id,
      centreId: this.state.bundle.centre.id,
      packageVersion: pkg.packageVersion,
      releaseAuthorityPublicKeyPem: pubPem,
    });
    if (!verified.valid || !verified.kReleaseCentre) {
      this.appendAudit(
        "LOCAL_RUNTIME_UNLOCK_ATTEMPT",
        "DENIED",
        this.state.bundle.centre.id,
        verified.reason ?? "INVALID_RELEASE_PAYLOAD"
      );
      this.persistAtomic();
      throw new TerminalError(
        403,
        verified.reason ?? "INVALID_RELEASE_TOKEN",
        `Release token rejected: ${verified.reason ?? "invalid signature or binding"}`
      );
    }

    const decrypted = decryptPaperPackageWithCentreKey({
      pkg,
      centrePrivateKeyPem: params.centrePrivateKeyPem,
      kReleaseCentre: verified.kReleaseCentre,
      packageSigningPublicKeyPem: this.packageSigningPublicKeyPem,
    });

    this.decryptedPaper = decrypted;
    this.state.unlockedAtIso ??= now.toISOString();
    this.state.releaseChannel = params.channel ?? "OFFLINE_SMS_COMPACT";
    this.state.compactReleasePayloadUsed = params.compactPayload.trim();
    this.appendAudit("LOCAL_RUNTIME_UNLOCKED", "ALLOWED", this.state.bundle.centre.id, undefined, {
      channel: this.state.releaseChannel,
      paperId: decrypted.paperId,
      questionCount: decrypted.questionCount,
    });
    this.persistAtomic();

    return {
      unlocked: true,
      paperId: decrypted.paperId,
      setName: decrypted.setName,
      questionCount: decrypted.questionCount,
      unlockedAtIso: this.state.unlockedAtIso,
      channel: this.state.releaseChannel,
    };
  }

  confirmCandidateOnLan(params: {
    candidateId: string;
    attendanceStatus: "PRESENT" | "ABSENT";
    operatorId: string;
  }) {
    const cand = this.state.bundle.candidates.find((c) => c.id === params.candidateId);
    if (!cand) {
      throw new TerminalError(404, "CANDIDATE_NOT_FOUND", "Candidate not found in local centre roster");
    }
    const nowIso = this.now().toISOString();
    this.state.candidateAttendance[cand.id] = {
      attendanceStatus: params.attendanceStatus,
      operatorConfirmedAt: params.attendanceStatus === "PRESENT" ? nowIso : null,
    };
    const seat = this.state.candidateSeats[cand.id];
    if (seat && params.attendanceStatus === "PRESENT") {
      this.state.workstationStatuses[seat.workstationId] = "CANDIDATE_VERIFIED";
    }
    this.appendAudit("LOCAL_CANDIDATE_CONFIRMED", "ALLOWED", params.operatorId, undefined, {
      candidateId: cand.id,
      attendanceStatus: params.attendanceStatus,
    });
    this.persistAtomic();
    return this.state.candidateAttendance[cand.id];
  }

  reassignCandidateOnLan(candidateId: string, workstationId: string, reason: string) {
    const current = this.state.candidateSeats[candidateId];
    const target = this.state.bundle.workstations.find((station) => station.id === workstationId);
    if (!current || !target || target.registrationStatus !== "REGISTERED") {
      throw new TerminalError(422, "INVALID_REASSIGNMENT", "Choose a registered workstation in this centre");
    }
    if (current.workstationId === target.id) return current;
    if (this.state.attemptsByCandidate[candidateId] ||
        Object.values(this.state.candidateSeats).some((seat) => seat.workstationId === target.id)) {
      throw new TerminalError(409, "SEAT_REASSIGNMENT_BLOCKED", "The destination must be vacant and the candidate must not have started");
    }
    const explanation = reason.trim();
    if (explanation.length < 5 || explanation.length > 300) {
      throw new TerminalError(422, "REASSIGNMENT_REASON_REQUIRED", "Enter a reason between 5 and 300 characters");
    }

    const previousStatus = this.state.workstationStatuses[current.workstationId];
    const targetStatus = this.state.workstationStatuses[target.id];
    const auditCount = this.state.auditEvents.length;
    const updated = { seatNumber: target.seatNumber, workstationId: target.id };
    this.state.candidateSeats[candidateId] = updated;
    this.state.workstationStatuses[current.workstationId] = "AWAITING_CANDIDATE";
    this.state.workstationStatuses[target.id] =
      this.state.candidateAttendance[candidateId]?.attendanceStatus === "PRESENT" ? "CANDIDATE_VERIFIED" : "AWAITING_CANDIDATE";
    this.appendAudit("LOCAL_SEAT_REASSIGNED", "ALLOWED", "local-operator", undefined, {
      candidateId,
      previousSeatNumber: current.seatNumber,
      seatNumber: target.seatNumber,
      reason: explanation,
    });
    try {
      this.persistAtomic();
    } catch {
      this.state.candidateSeats[candidateId] = current;
      this.state.workstationStatuses[current.workstationId] = previousStatus;
      this.state.workstationStatuses[target.id] = targetStatus;
      this.state.auditEvents.length = auditCount;
      throw new TerminalError(409, "SEAT_REASSIGNMENT_WRITE_FAILED", "The local seat change could not be saved");
    }
    return updated;
  }

  private authenticateWorkstation(workstationCode: string, deviceSecret: string) {
    const normalized = workstationCode.trim().toUpperCase();
    const ws = this.state.bundle.workstations.find((w) => w.code === normalized);
    if (!ws || ws.registrationStatus !== "REGISTERED") {
      this.appendAudit("LOCAL_WS_AUTH", "DENIED", normalized, "WORKSTATION_NOT_FOUND");
      this.persistAtomic();
      throw new TerminalError(401, "WORKSTATION_AUTH_FAILED", "Invalid local workstation identity");
    }
    if (!verifyWorkstationSecret(deviceSecret, ws.credentialHash)) {
      this.appendAudit("LOCAL_WS_AUTH", "DENIED", ws.id, "INVALID_DEVICE_CREDENTIAL");
      this.persistAtomic();
      throw new TerminalError(401, "WORKSTATION_AUTH_FAILED", "Invalid workstation device credential");
    }
    return ws;
  }

  registerBrowserDevice(workstationCode: string, deviceSecret: string) {
    const station = this.authenticateWorkstation(workstationCode, deviceSecret);
    const device = Buffer.from(JSON.stringify({
      code: station.code,
      version: station.credentialVersion,
      expires: Date.now() + 24 * 60 * 60_000,
    })).toString("base64url");
    return `${device}.${this.signDevice(device)}`;
  }

  private signDevice(device: string) {
    return crypto.createHmac("sha256", this.sessionSecret).update(`browser-device:${device}`).digest("base64url");
  }

  private getBrowserDevice(token: string) {
    const [device, mac, extra] = token.split(".");
    if (device && mac && !extra) {
      const expected = Buffer.from(this.signDevice(device));
      const actual = Buffer.from(mac);
      if (actual.length === expected.length && crypto.timingSafeEqual(actual, expected)) {
        const claims = JSON.parse(Buffer.from(device, "base64url").toString("utf8"));
        const station = this.state.bundle.workstations.find((item) => item.code === claims.code);
        if (claims.expires > Date.now() && station?.registrationStatus === "REGISTERED" &&
            station.credentialVersion === claims.version) return station;
      }
    }
    throw new TerminalError(401, "DEVICE_SETUP_REQUIRED", "Ask the operator to authenticate this workstation");
  }

  getDeviceReadiness(token: string) {
    const station = this.getBrowserDevice(token);
    return {
      workstationCode: station.code,
      seatNumber: station.seatNumber,
      centreCode: this.state.bundle.centre.code,
      centreName: this.state.bundle.centre.name,
      exam: this.state.bundle.exam,
      unlocked: Boolean(this.decryptedPaper),
    };
  }

  identifyCandidate(params: {
    workstationCode: string;
    deviceSecret: string;
    rollNumber: string;
    fullName: string;
    browserDeviceToken?: string;
  }) {
    const ws = params.browserDeviceToken !== undefined
      ? this.getBrowserDevice(params.browserDeviceToken)
      : this.authenticateWorkstation(params.workstationCode, params.deviceSecret);
    const roll = params.rollNumber.trim().toUpperCase();
    const nameNorm = params.fullName.trim().replace(/\s+/g, " ").toLowerCase();

    const cand = this.state.bundle.candidates.find(
      (c) => c.rollNumber.toUpperCase() === roll
    );
    if (!cand) {
      this.appendAudit("LOCAL_CANDIDATE_IDENTIFY", "DENIED", ws.id, "CANDIDATE_NOT_IN_CENTRE_ROSTER", {
        rollNumber: roll,
      });
      this.persistAtomic();
      throw new TerminalError(403, "CANDIDATE_NOT_FOUND", "Candidate roll number not registered at this centre");
    }

    const seat = this.state.candidateSeats[cand.id];
    if (!seat || seat.workstationId !== ws.id) {
      this.appendAudit("LOCAL_CANDIDATE_IDENTIFY", "DENIED", ws.id, "WRONG_WORKSTATION_SEAT", {
        expectedSeat: seat?.seatNumber ?? null,
        actualSeat: ws.seatNumber,
      });
      this.persistAtomic();
      throw new TerminalError(
        403,
        "WRONG_WORKSTATION_SEAT",
        `Candidate assigned to seat ${seat?.seatNumber ?? "none"}, not ${ws.code}`
      );
    }

    if (cand.fullName.trim().replace(/\s+/g, " ").toLowerCase() !== nameNorm) {
      this.appendAudit("LOCAL_CANDIDATE_IDENTIFY", "DENIED", ws.id, "NAME_MISMATCH");
      this.persistAtomic();
      throw new TerminalError(403, "NAME_MISMATCH", "Candidate name mismatch");
    }

    if (cand.eligibilityStatus !== "ELIGIBLE") {
      throw new TerminalError(403, "CANDIDATE_INELIGIBLE", "Candidate is not eligible");
    }

    const att = this.state.candidateAttendance[cand.id];
    if (
      att?.attendanceStatus !== "PRESENT" || !att.operatorConfirmedAt
    ) {
      throw new TerminalError(
        403,
        "OPERATOR_CONFIRMATION_REQUIRED",
        "Centre operator must confirm attendance and identity first"
      );
    }

    const existingAttempt = this.state.attemptsByCandidate[cand.id];
    this.state.workstationStatuses[ws.id] =
      existingAttempt?.attemptStatus === "IN_PROGRESS"
        ? "IN_PROGRESS"
        : existingAttempt?.attemptStatus === "SUBMITTED"
          ? "SUBMITTED"
          : "CANDIDATE_VERIFIED";

    const sessionToken = signWorkstationSessionToken({
      candidateId: cand.id,
      examId: this.state.bundle.exam.id,
      centreId: this.state.bundle.centre.id,
      workstationId: ws.id,
      workstationCode: ws.code,
      seatNumber: ws.seatNumber,
      rollNumber: cand.rollNumber,
    }, 8 * 3600, this.sessionSecret);

    this.appendAudit("LOCAL_CANDIDATE_VERIFIED", "ALLOWED", ws.id, undefined, {
      candidateId: cand.id,
      rollNumber: cand.rollNumber,
      seatNumber: ws.seatNumber,
    });
    this.persistAtomic();

    return {
      sessionToken,
      localRuntimeMode: true,
      workstation: {
        id: ws.id,
        code: ws.code,
        seatNumber: ws.seatNumber,
        centreId: this.state.bundle.centre.id,
        centreCode: this.state.bundle.centre.code,
        centreName: this.state.bundle.centre.name,
        centreLocation: this.state.bundle.centre.registeredLocation,
      },
      candidate: {
        id: cand.id,
        rollNumber: cand.rollNumber,
        fullName: cand.fullName,
        seatNumber: seat.seatNumber,
        attendanceStatus: att?.attendanceStatus ?? cand.attendanceStatus,
        existingAttemptStatus: existingAttempt?.attemptStatus ?? null,
      },
      exam: this.state.bundle.exam,
    };
  }

  private verifySession(token: string) {
    const claims = verifyWorkstationSessionToken(token, this.sessionSecret);
    const seat = this.state.candidateSeats[claims.candidateId];
    const attendance = this.state.candidateAttendance[claims.candidateId];
    if (claims.examId !== this.state.bundle.exam.id ||
        claims.centreId !== this.state.bundle.centre.id ||
        seat?.workstationId !== claims.workstationId ||
        attendance?.attendanceStatus !== "PRESENT" || !attendance.operatorConfirmedAt) {
      throw new TerminalError(403, "SESSION_SCOPE_MISMATCH", "Candidate session is no longer valid for this seat");
    }
    return claims;
  }

  verifyBrowserSession(token: string, deviceCookie: string): void {
    const device = this.getBrowserDevice(deviceCookie);
    const claims = this.verifySession(token);
    if (device.id !== claims.workstationId) {
      throw new TerminalError(403, "SESSION_DEVICE_MISMATCH", "This candidate session belongs to another workstation");
    }
  }

  getWaitingRoomStatus(sessionToken: string) {
    const claims = this.verifySession(sessionToken);
    if (claims.centreId !== this.state.bundle.centre.id || claims.examId !== this.state.bundle.exam.id) {
      throw new TerminalError(403, "WRONG_CENTRE_OR_EXAM", "Session does not match this centre runtime");
    }
    const now = this.now();
    const startMs = new Date(this.state.bundle.exam.startTimeIso).getTime();
    const endMs = new Date(this.state.bundle.exam.endTimeIso).getTime();
    const unlocked = Boolean(this.decryptedPaper);
    const withinExamWindow = now.getTime() >= startMs && now.getTime() < endMs;
    const existing = this.state.attemptsByCandidate[claims.candidateId];
    this.finalizeExpiredAttempts(now);

    let blockingReason: string | null = null;
    if (!unlocked) {
      blockingReason = "PAPER_NOT_UNLOCKED_AT_CENTRE";
    } else if (now.getTime() < startMs) {
      blockingReason = "BEFORE_EXAM_START_TIME";
    } else if (now.getTime() >= endMs) {
      blockingReason = "EXAM_WINDOW_CLOSED";
    }

    return {
      examId: this.state.bundle.exam.id,
      examName: this.state.bundle.exam.name,
      centreId: claims.centreId,
      workstationCode: claims.workstationCode,
      seatNumber: claims.seatNumber,
      durationMinutes: this.state.bundle.exam.durationMinutes,
      releaseTimeIso: this.state.bundle.exam.releaseTimeIso,
      startTimeIso: this.state.bundle.exam.startTimeIso,
      endTimeIso: this.state.bundle.exam.endTimeIso,
      serverTimeIso: now.toISOString(),
      paperAssigned: true,
      releaseAuthorized: unlocked,
      trustedTimeAuthorized: unlocked,
      withinExamWindow,
      canStart: unlocked && withinExamWindow,
      blockingReason,
      existingAttemptId: existing?.localAttemptId ?? null,
      existingAttemptStatus: existing?.attemptStatus ?? null,
      localRuntimeMode: true,
    };
  }

  startOrResumeAttempt(sessionToken: string, shuffleQuestionOrder = false) {
    const claims = this.verifySession(sessionToken);
    const wr = this.getWaitingRoomStatus(sessionToken);
    const existing = this.state.attemptsByCandidate[claims.candidateId];
    if (existing && existing.attemptStatus === "IN_PROGRESS" && wr.canStart) {
      return existing;
    }
    if (existing) {
      throw new TerminalError(409, "ATTEMPT_ALREADY_FINALIZED", `Attempt already ${existing.attemptStatus}`);
    }
    if (!wr.canStart || !this.decryptedPaper) {
      throw new TerminalError(403, wr.blockingReason ?? "EXAM_NOT_READY", `Cannot start: ${wr.blockingReason}`);
    }

    const now = this.now();
    const deadline = computeAuthoritativeDeadline({
      startedAt: now,
      durationMinutes: this.state.bundle.exam.durationMinutes,
      examEndTime: new Date(this.state.bundle.exam.endTimeIso),
    });

    const baseIds = this.decryptedPaper.questions.map((q) => q.id);
    const orderIds = shuffleQuestionOrder
      ? buildShuffledQuestionOrder(baseIds, claims.candidateId, claims.examId)
      : baseIds;

    const attempt: LocalAttemptState = {
      localAttemptId: `loc-${crypto.randomUUID()}`,
      examId: claims.examId,
      candidateId: claims.candidateId,
      rollNumber: claims.rollNumber,
      centreId: claims.centreId,
      workstationId: claims.workstationId,
      workstationCode: claims.workstationCode,
      seatNumber: claims.seatNumber,
      paperId: this.decryptedPaper.paperId,
      questionOrderIds: orderIds,
      attemptStatus: "IN_PROGRESS",
      startedAtIso: now.toISOString(),
      deadlineIso: deadline.toISOString(),
      lastSavedAtIso: null,
      submittedAtIso: null,
      submissionReason: null,
      answers: {},
      sessionEvents: [],
    };

    this.state.attemptsByCandidate[claims.candidateId] = attempt;
    this.state.workstationStatuses[claims.workstationId] = "IN_PROGRESS";
    this.appendAudit("LOCAL_ATTEMPT_STARTED", "ALLOWED", claims.workstationId, undefined, {
      candidateId: claims.candidateId,
      localAttemptId: attempt.localAttemptId,
    });
    this.persistAtomic();
    return attempt;
  }

  getAttemptQuestions(sessionToken: string) {
    const claims = this.verifySession(sessionToken);
    const attempt = this.state.attemptsByCandidate[claims.candidateId];
    if (!attempt) {
      throw new TerminalError(404, "ATTEMPT_NOT_FOUND", "Start attempt before reading questions");
    }
    if (attempt.attemptStatus !== "IN_PROGRESS") {
      throw new TerminalError(409, "ATTEMPT_NOT_ACTIVE", `Attempt is ${attempt.attemptStatus}`);
    }
    if (!this.decryptedPaper) {
      throw new TerminalError(409, "RUNTIME_NOT_UNLOCKED", "Centre paper not unlocked in runtime");
    }
    const now = this.now();
    if (now.getTime() >= new Date(attempt.deadlineIso).getTime()) {
      throw new TerminalError(409, "ATTEMPT_EXPIRED", "Authoritative deadline passed");
    }

    const qById = new Map(this.decryptedPaper.questions.map((q) => [q.id, q]));
    const questions = attempt.questionOrderIds.map((qId, idx) => {
      const q = qById.get(qId)!;
      const saved = attempt.answers[q.id];
      return {
        questionId: q.id,
        questionNumber: idx + 1,
        questionVersion: q.version,
        topicCode: q.topicCode,
        topicName: q.topicCode,
        subject: q.subject,
        blocks: q.blocks,
        options: q.options.map((o) => ({ id: o.id, blocks: o.blocks })),
        hasImages: q.hasImages,
        hasMathML: q.hasMathML,
        hasHtml: q.hasHtml,
        savedAnswer: saved?.selectedOption ?? null,
        markedForReview: saved?.markedForReview ?? false,
        revision: saved?.revision ?? 0,
      };
    });

    return {
      attemptId: attempt.localAttemptId,
      examId: attempt.examId,
      examName: this.state.bundle.exam.name,
      centreId: claims.centreId,
      workstationCode: claims.workstationCode,
      seatNumber: claims.seatNumber,
      startedAt: attempt.startedAtIso,
      deadline: attempt.deadlineIso,
      serverTime: now.toISOString(),
      questionCount: questions.length,
      questions,
    };
  }

  saveAnswer(params: {
    sessionToken: string;
    questionId: string;
    selectedOption: string;
    markedForReview?: boolean;
    expectedRevision?: number;
  }) {
    const claims = this.verifySession(params.sessionToken);
    const attempt = this.state.attemptsByCandidate[claims.candidateId];
    if (!attempt || attempt.attemptStatus !== "IN_PROGRESS") {
      throw new TerminalError(409, "ATTEMPT_NOT_ACTIVE", "Attempt is not active");
    }
    const now = this.now();
    if (now.getTime() >= new Date(attempt.deadlineIso).getTime()) {
      throw new TerminalError(409, "ATTEMPT_DEADLINE_EXCEEDED", "Examination deadline expired");
    }
    if (!attempt.questionOrderIds.includes(params.questionId)) {
      throw new TerminalError(422, "QUESTION_NOT_IN_PAPER", "Question not in assigned centre paper");
    }

    const question = this.decryptedPaper?.questions.find((item) => item.id === params.questionId);
    if (!question) {
      throw new TerminalError(409, "RUNTIME_NOT_UNLOCKED", "Centre paper must be reloaded");
    }
    if (params.selectedOption !== "" && !question.options.some((option) => option.id === params.selectedOption)) {
      throw new TerminalError(422, "INVALID_OPTION", "Answer option is outside the assigned question");
    }
    const existing = attempt.answers[params.questionId];
    const markedForReview = params.markedForReview ?? existing?.markedForReview ?? false;
    if (existing && existing.selectedOption === params.selectedOption && existing.markedForReview === markedForReview) {
      return {
        attemptId: attempt.localAttemptId,
        questionId: existing.questionId,
        selectedOption: existing.selectedOption,
        markedForReview,
        revision: existing.revision,
        savedAt: existing.answeredAtIso,
      };
    }
    if (
      params.expectedRevision !== undefined &&
      (existing?.revision ?? 0) !== params.expectedRevision
    ) {
      throw new TerminalError(409, "STALE_ANSWER_REVISION", "Newer answer revision exists");
    }

    const nextRev = (existing?.revision ?? 0) + 1;
    const saved: LocalAnswerState = {
      questionId: params.questionId,
      questionVersion: question.version,
      selectedOption: params.selectedOption,
      markedForReview,
      revision: nextRev,
      answeredAtIso: now.toISOString(),
    };
    const previous = attempt.lastSavedAtIso;
    attempt.answers[params.questionId] = saved;
    attempt.lastSavedAtIso = now.toISOString();
    try {
      this.persistAtomic();
    } catch {
      if (existing) attempt.answers[params.questionId] = existing;
      else delete attempt.answers[params.questionId];
      attempt.lastSavedAtIso = previous;
      throw new TerminalError(409, "ANSWER_WRITE_FAILED", "Answer is pending. Retry when local storage is available");
    }

    return {
      attemptId: attempt.localAttemptId,
      questionId: saved.questionId,
      selectedOption: saved.selectedOption,
      markedForReview: saved.markedForReview,
      revision: saved.revision,
      savedAt: saved.answeredAtIso,
    };
  }

  recordSessionEvent(params: {
    sessionToken: string;
    eventType: string;
    clientTimestampIso?: string;
    metadata?: Record<string, unknown>;
  }) {
    const claims = this.verifySession(params.sessionToken);
    if (!ALLOWED_SESSION_EVENTS.has(params.eventType)) {
      throw new TerminalError(422, "INVALID_EVENT_TYPE", "Unsupported session event type");
    }
    const attempt = this.state.attemptsByCandidate[claims.candidateId];
    if (!attempt) {
      throw new TerminalError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
    }
    if (attempt.attemptStatus !== "IN_PROGRESS" || attempt.sessionEvents.length >= 1_000) {
      throw new TerminalError(409, "SESSION_EVENT_LIMIT", "Session telemetry is closed");
    }
    if (params.clientTimestampIso && !Number.isFinite(Date.parse(params.clientTimestampIso))) {
      throw new TerminalError(422, "INVALID_EVENT_TIME", "Client event time is invalid");
    }
    attempt.sessionEvents.push({
      eventType: params.eventType,
      clientTimestampIso: params.clientTimestampIso ? new Date(params.clientTimestampIso).toISOString() : null,
      serverReceivedAtIso: this.now().toISOString(),
      metadata: {},
    });
    this.persistAtomic();
    return { recorded: true, nonConclusiveSignal: true };
  }

  submitAttempt(sessionToken: string, reason?: string) {
    const claims = this.verifySession(sessionToken);
    const attempt = this.state.attemptsByCandidate[claims.candidateId];
    if (!attempt) {
      throw new TerminalError(404, "ATTEMPT_NOT_FOUND", "Attempt not found");
    }
    if (attempt.attemptStatus === "SUBMITTED" || attempt.attemptStatus === "AUTO_SUBMITTED") {
      return {
        attemptId: attempt.localAttemptId,
        status: attempt.attemptStatus,
        submittedAt: attempt.submittedAtIso,
        answeredCount: Object.values(attempt.answers).filter((a) => a.selectedOption !== "").length,
        idempotentReplay: true,
      };
    }

    this.finalizeAttempt(attempt, this.now(), reason);

    return {
      attemptId: attempt.localAttemptId,
      status: attempt.attemptStatus,
      submittedAt: attempt.submittedAtIso,
      answeredCount: Object.values(attempt.answers).filter((a) => a.selectedOption !== "").length,
      idempotentReplay: false,
    };
  }

  private finalizeAttempt(attempt: LocalAttemptState, now: Date, reason?: string) {
    const previousStatus = this.state.workstationStatuses[attempt.workstationId];
    const previousAuditCount = this.state.auditEvents.length;
    const deadlineMs = new Date(attempt.deadlineIso).getTime();
    const submittedAt = now.getTime() > deadlineMs ? new Date(deadlineMs) : now;
    attempt.attemptStatus = now.getTime() >= deadlineMs ? "AUTO_SUBMITTED" : "SUBMITTED";
    attempt.submittedAtIso = submittedAt.toISOString();
    attempt.submissionReason = reason ?? "CANDIDATE_SUBMITTED_LOCAL";
    this.state.workstationStatuses[attempt.workstationId] = "SUBMITTED";

    this.appendAudit("LOCAL_ATTEMPT_SUBMITTED", "ALLOWED", attempt.workstationId, undefined, {
      candidateId: attempt.candidateId,
      localAttemptId: attempt.localAttemptId,
    });
    try {
      this.persistAtomic();
    } catch {
      attempt.attemptStatus = "IN_PROGRESS";
      attempt.submittedAtIso = null;
      attempt.submissionReason = null;
      this.state.workstationStatuses[attempt.workstationId] = previousStatus;
      this.state.auditEvents.length = previousAuditCount;
      throw new TerminalError(409, "SUBMISSION_WRITE_FAILED", "Submission is pending. Retry when local storage is available");
    }

  }

  finalizeExpiredAttempts(now = this.now()): void {
    for (const attempt of Object.values(this.state.attemptsByCandidate)) {
      if (attempt.attemptStatus === "IN_PROGRESS" && now.getTime() >= Date.parse(attempt.deadlineIso)) {
        this.finalizeAttempt(attempt, now, "CENTRE_DEADLINE_ELAPSED");
      }
    }
  }

  getOperatorDashboardState() {
    return {
      health: this.getHealth(),
      workstations: this.state.bundle.workstations.map((w) => {
        const cand = this.state.bundle.candidates.find(
          (c) => this.state.candidateSeats[c.id]?.workstationId === w.id
        );
        const attempt = cand ? this.state.attemptsByCandidate[cand.id] : undefined;
        return {
          id: w.id,
          code: w.code,
          seatNumber: w.seatNumber,
          operationalStatus: this.state.workstationStatuses[w.id] ?? "AWAITING_CANDIDATE",
          candidate: cand
            ? {
                id: cand.id,
                rollNumber: cand.rollNumber,
                fullName: cand.fullName,
                attendanceStatus: this.state.candidateAttendance[cand.id]?.attendanceStatus ?? cand.attendanceStatus,
                attemptStatus: attempt?.attemptStatus ?? null,
              }
            : null,
        };
      }),
      recentAuditEvents: this.state.auditEvents.slice(-50).reverse(),
    };
  }

  prepareAutomaticSync(): CentreSyncBundle | null {
    if (!this.state.unlockedAtIso || this.state.syncReceipt || this.now().getTime() < Date.parse(this.state.bundle.exam.endTimeIso)) return null;
    if (!this.state.pendingSync) {
      this.state.pendingSync = this.exportSyncBundle();
      this.persistAtomic();
    }
    return this.state.pendingSync;
  }

  recordSyncReceipt(batchId: string, status: string) {
    if (this.state.pendingSync?.batchId !== batchId) throw new Error("Unexpected synchronisation receipt");
    this.state.syncReceipt = { batchId, status };
    delete this.state.pendingSync;
    this.persistAtomic();
  }

  exportSyncBundle(batchId?: string): CentreSyncBundle {
    this.finalizeExpiredAttempts();
    const id = batchId ?? `sync-${crypto.randomUUID()}`;
    const unlockReceipt =
      this.state.unlockedAtIso && this.state.releaseChannel
        ? {
            unlockedAtIso: this.state.unlockedAtIso,
            channel: this.state.releaseChannel,
            packageId: this.state.bundle.encryptedPackage.id,
            verifiedOffline: this.state.releaseChannel === "OFFLINE_SMS_COMPACT",
          }
        : null;

    const core = {
      syncVersion: "gp-centre-sync-v1" as const,
      batchId: id,
      examId: this.state.bundle.exam.id,
      centreId: this.state.bundle.centre.id,
      centreCode: this.state.bundle.centre.code,
      exportedAtIso: this.now().toISOString(),
      clockReferenceNote: this.state.clockReferenceNote,
      unlockReceipt,
      attempts: Object.values(this.state.attemptsByCandidate).filter((attempt) => attempt.attemptStatus !== "IN_PROGRESS"),
      localAuditEvents: this.state.auditEvents,
    };
    const payloadHash = computeSyncBundleHash(core);
    return { ...core, payloadHash };
  }
}

export function computeSyncBundleHash(
  core: Omit<CentreSyncBundle, "payloadHash">
): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(core), "utf8")
    .digest("hex");
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size <= 16_384) chunks.push(bytes);
  }
  if (size > 16_384) throw new TerminalError(422, "BODY_TOO_LARGE", "Request exceeds the local size limit");
  try {
    const text = Buffer.concat(chunks).toString("utf8").trim();
    const body: unknown = text ? JSON.parse(text) : {};
    if (typeof body !== "object" || !body || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new TerminalError(422, "INVALID_BODY", "Request must contain a JSON object");
  }
}

function extractBearer(req: http.IncomingMessage): string {
  const auth = req.headers.authorization ?? "";
  if (!auth.startsWith("Bearer ")) {
    throw new TerminalError(401, "MISSING_SESSION_TOKEN", "Workstation session token required");
  }
  return auth.slice(7).trim();
}

export function createLocalCentreHttpServer(
  engine: LocalCentreRuntimeEngine,
  options: {
    operatorToken?: string;
    centrePrivateKeyPem?: string;
    terminalAssets?: { script: Buffer; stylesheet: Buffer };
    tls?: https.ServerOptions;
  } = {}
): http.Server {
  const centreCode = engine.getHealth().centreCode;
  const demoPrefix = /^[A-Z0-9-]+$/.test(centreCode) ? `/demo-centres/${centreCode}` : "";
  const handle: http.RequestListener = async (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const basePath = demoPrefix && url.pathname.startsWith(`${demoPrefix}/`) ? demoPrefix : "";
    if (basePath) url.pathname = url.pathname.slice(basePath.length);
    try {
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) {
        throw new TerminalError(403, "CROSS_ORIGIN_DENIED", "Use the centre runtime origin");
      }
      if (url.pathname.startsWith("/local/operator/")) {
        const expected = Buffer.from(options.operatorToken ?? "");
        const received = Buffer.from(extractBearer(req));
        if (expected.length < 32 || expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
          throw new TerminalError(401, "OPERATOR_AUTH_REQUIRED", "Local operator credential required");
        }
      }
      if (req.method === "GET" && options.terminalAssets) {
        if (url.pathname === "/" || url.pathname === "/terminal" || url.pathname === "/operator") {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'");
          res.end(`<!doctype html><html lang="en" class="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Examination terminal</title><link rel="stylesheet" href="${basePath}/terminal.css"><div id="terminal" data-base-path="${basePath}"></div><script defer src="${basePath}/terminal.js"></script></html>`);
          return;
        }
        if (url.pathname === "/terminal.js" || url.pathname === "/terminal.css") {
          const script = url.pathname === "/terminal.js";
          res.setHeader("Content-Type", script ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8");
          res.end(script ? options.terminalAssets.script : options.terminalAssets.stylesheet);
          return;
        }
      }
      if (req.method === "GET" && url.pathname === "/local/health") {
        res.writeHead(200);
        res.end(JSON.stringify(engine.getHealth()));
        return;
      }
      if (req.method === "GET" && url.pathname === "/local/operator/status") {
        res.writeHead(200);
        res.end(JSON.stringify(engine.getOperatorDashboardState()));
        return;
      }
      if (req.method === "POST" && url.pathname === "/local/operator/unlock") {
        const body = await readJsonBody(req);
        if (!options.centrePrivateKeyPem) throw new TerminalError(409, "CENTRE_KEY_UNAVAILABLE", "Configure the private key on the centre server");
        const result = engine.unlockWithReleasePayload({
          compactPayload: String(body.compactPayload ?? ""),
          centrePrivateKeyPem: options.centrePrivateKeyPem,
          channel: body.channel === "ONLINE_API" ? "ONLINE_API" : "OFFLINE_SMS_COMPACT",
        });
        res.writeHead(200);
        res.end(JSON.stringify(result));
        return;
      }
      if (req.method === "POST" && url.pathname === "/local/operator/confirm") {
        const body = await readJsonBody(req);
        const result = engine.confirmCandidateOnLan({
          candidateId: String(body.candidateId ?? ""),
          attendanceStatus: body.attendanceStatus === "ABSENT" ? "ABSENT" : "PRESENT",
          operatorId: "local-operator",
        });
        res.writeHead(200);
        res.end(JSON.stringify(result));
        return;
      }
      if (req.method === "POST" && url.pathname === "/local/operator/reassign") {
        const body = await readJsonBody(req);
        const seat = engine.reassignCandidateOnLan(
          String(body.candidateId ?? ""), String(body.workstationId ?? ""), String(body.reason ?? "")
        );
        res.end(JSON.stringify({ seat }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/local/operator/export-sync") {
        res.writeHead(200);
        res.end(JSON.stringify(engine.exportSyncBundle()));
        return;
      }
      const deviceCookie = (req.headers.cookie ?? "").split(";")
        .map((value) => value.trim()).find((value) => value.startsWith("gp-device="))?.slice(10) ?? "";
      if (req.method === "POST" && url.pathname === "/local/workstation/device") {
        const body = await readJsonBody(req);
        const token = engine.registerBrowserDevice(String(body.workstationCode ?? ""), String(body.deviceSecret ?? ""));
        res.setHeader("Set-Cookie", `gp-device=${token}; HttpOnly; SameSite=Strict; Path=${basePath}/local/workstation; Max-Age=86400${options.tls ? "; Secure" : ""}`);
        res.end(JSON.stringify(engine.getDeviceReadiness(token)));
        return;
      }
      if (req.method === "GET" && url.pathname === "/local/workstation/device") {
        res.end(JSON.stringify(engine.getDeviceReadiness(deviceCookie)));
        return;
      }
      if (req.method === "POST" && url.pathname === "/local/workstation/identify") {
        const body = await readJsonBody(req);
        const result = engine.identifyCandidate({
          workstationCode: String(body.workstationCode ?? ""),
          deviceSecret: String(body.deviceSecret ?? ""),
          rollNumber: String(body.rollNumber ?? ""),
          fullName: String(body.fullName ?? ""),
          browserDeviceToken: options.terminalAssets ? deviceCookie : undefined,
        });
        res.writeHead(200);
        res.end(JSON.stringify(result));
        return;
      }
      const workstationSession = () => {
        const token = extractBearer(req);
        if (options.terminalAssets) engine.verifyBrowserSession(token, deviceCookie);
        return token;
      };
      if (req.method === "GET" && url.pathname === "/local/workstation/waiting-room") {
        const token = workstationSession();
        const waitingRoom = engine.getWaitingRoomStatus(token);
        res.end(JSON.stringify({ waitingRoom }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/local/workstation/start") {
        const token = workstationSession();
        const body = await readJsonBody(req);
        const attempt = engine.startOrResumeAttempt(token, Boolean(body.shuffleQuestionOrder));
        res.writeHead(200);
        res.end(JSON.stringify({ attempt }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/local/workstation/questions") {
        const token = workstationSession();
        const questions = engine.getAttemptQuestions(token);
        res.end(JSON.stringify(questions));
        return;
      }
      if (req.method === "PUT" && url.pathname === "/local/workstation/answer") {
        const token = workstationSession();
        const body = await readJsonBody(req);
        const saved = engine.saveAnswer({
          sessionToken: token,
          questionId: String(body.questionId ?? ""),
          selectedOption: String(body.selectedOption ?? ""),
          markedForReview: typeof body.markedForReview === "boolean" ? body.markedForReview : undefined,
          expectedRevision: typeof body.expectedRevision === "number" ? body.expectedRevision : undefined,
        });
        res.writeHead(200);
        res.end(JSON.stringify({ saved }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/local/workstation/submit") {
        const token = workstationSession();
        const body = await readJsonBody(req);
        const receipt = engine.submitAttempt(
          token,
          typeof body.reason === "string" ? body.reason : undefined
        );
        res.writeHead(200);
        res.end(JSON.stringify({ receipt }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/local/workstation/event") {
        const token = workstationSession();
        const body = await readJsonBody(req);
        const out = engine.recordSessionEvent({
          sessionToken: token,
          eventType: String(body.eventType ?? ""),
          clientTimestampIso: typeof body.clientTimestampIso === "string" ? body.clientTimestampIso : undefined,
          metadata: typeof body.metadata === "object" && body.metadata !== null ? (body.metadata as Record<string, unknown>) : undefined,
        });
        res.writeHead(200);
        res.end(JSON.stringify(out));
        return;
      }

      res.writeHead(404);
      res.end(JSON.stringify({ error: { code: "NOT_FOUND", message: "Unknown local runtime route" } }));
    } catch (err) {
      if (err instanceof TerminalError) {
        res.writeHead(err.status);
        res.end(JSON.stringify({ error: { code: err.code, message: err.message } }));
        return;
      }
      res.writeHead(500);
      res.end(
        JSON.stringify({
          error: {
            code: "LOCAL_RUNTIME_ERROR",
            message: "Local runtime could not complete the operation",
          },
        })
      );
    }
  };
  return options.tls ? https.createServer(options.tls, handle) : http.createServer(handle);
}
