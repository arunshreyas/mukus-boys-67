# ARCHITECTURE.md — GHOST PAPER (`secured`)

## 1. System Overview
GHOST PAPER is a modular monolith built on **Next.js App Router**, **TypeScript**, **Prisma ORM**, **Supabase PostgreSQL**, and **Clerk**, designed for secure, fair, and offline-resilient examination delivery.

## 2. Implemented Phases

### Phase 1 — Foundation
- **Question Bank:** 3,000 validated Biology MCQs (`1,307` NEETPYQ + `1,693` `SYNTHETIC_DEMO_ONLY`), 10 topics (`BIO-01`–`BIO-10`, 300 each), 40 setters (75 each). Question content and answer keys are stored in separate AES-256-GCM JSONB envelopes (`services/crypto/question-cipher.ts`).
- **Identity & RBAC:** Clerk authentication mapped to five active application roles (`TRUSTEE`, `SETTER`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT`) with deny-by-default permissions (`lib/auth/permissions.ts`). Standalone `ADMIN` is retired (`ROLE_PERMISSIONS.ADMIN = []`) and consolidated into Five-Trustee Governance; see [docs/TRUSTEE_GOVERNANCE_ARCHITECTURE.md](docs/TRUSTEE_GOVERNANCE_ARCHITECTURE.md).
- **Centres & Connectivity:** 500 centres (`CTR-001`–`CTR-500`) with independent `ConnectivityStatus` (`ONLINE`, `OFFLINE`, `UNKNOWN`) and `ExamMode` (`DIGITAL`, `PHYSICAL`).
- **Audit Logging:** Hash-chained `AuditLog` serialised with PostgreSQL `pg_advisory_xact_lock` (`lib/audit/audit-log.ts`).

### Phase 2 — Examination Lifecycle, Generation & Fairness
- **State Machine:** `DRAFT -> SCHEDULED -> GENERATING -> GENERATED -> VALIDATING -> VALIDATED -> FROZEN -> ENCRYPTED -> DISTRIBUTED -> RELEASED -> IN_PROGRESS -> CLOSED` (plus `FAILED`, `CANCELLED`).
- **Durable Scheduler:** `GenerationJob` queue executed by `services/scheduler/generation-scheduler.ts` (`npm run scheduler:run` or `POST /api/v1/scheduler/run`).
- **Paper Generation & Fairness:** Generates 500 unique 90-question papers (9/topic, $\le 6$/setter) and optimises 1PL IRT expected scores at $\theta \in \{-1, 0, +1\}$ to spread $\le 0.5$ marks, verified by an independent batch validator.
- **Signed Commitments:** Canonical assignment manifest hashed with SHA-256 and signed with Ed25519 (`services/commitments/assignment-commitment.ts`).

### Phase 3 — Cybersecurity, Secure Distribution & Offline Delivery
- **Centre Credentials (`services/credentials/`):** X25519/Ed25519 key lifecycle (enrolment, activation, rotation, revocation) separate from Clerk sessions.
- **Paper Encryption & Signed Packages (`services/crypto/paper-package.ts`):** AES-256-GCM per-paper encryption using `gp-release-v1` (3-of-5 Shamir trustee secret + `TTA` time secret + Centre X25519 ECDH), excluding answer keys.
- **Distribution (`services/distribution/`):** Advances all 500 centres through `AVAILABLE -> DOWNLOADED -> VERIFIED` with idempotent acknowledgements.
- **Trustee & Trusted-Time Authority (`services/release/`, `services/time-authority/`):** 3-of-5 Shamir share release + independent `TTA` time gate (`now >= releaseTime`).
- **Offline Release & Printing (`lib/offline/`, `app/centre/offline/`):** Compact `119`-byte binary / `163`-byte `GP1:` payload, Service Worker + IndexedDB + Web Crypto local decryption, and white-background printable 90-question paper view without answer keys.
- **Security Incidents (`services/incidents/`):** Automated `SecurityIncident` creation and `INVESTIGATOR`-restricted review/resolution workflow (`TRUSTEE` has read-only incident monitoring).

### Phase 4 & 5 — Student Lifecycle, Consolidated Trustee Governance & Unified National Exam
- **Unified National Examination Domain Model:** One `Exam` record binds all `500` centres (`ExamCentre`), one `500`-paper generation batch, one IRT fairness check across all `500` papers together ($\theta \in \{-1, 0, +1\}$), one frozen `AssignmentCommitment`, one `3-of-5` trustee quorum, and one `TTA` time boundary. Centre connectivity (`400 ONLINE` / `100 OFFLINE`, explicitly separating live `HEARTBEAT` from `SIMULATION`) determines only the release delivery mechanism (`ONLINE_API` vs `OFFLINE_SMS_COMPACT` `<= 200` bytes) and is strictly independent of `ExamMode` (`PHYSICAL` / `DIGITAL`) and student eligibility.
- **Student Lifecycle & Evaluation (`services/student/`, `services/evaluation/`):** Candidate onboarding (`StudentProfile`), exam enrolment (`ExamEnrollment`), digital exam sessions & autosave (`ExamAttempt`, `StudentAnswer`), deterministic evaluation, physical CSV grading, and `TRUSTEE`-governed result publication.
- **Five-Trustee Governance Portal (`/trustee/*`):** Consolidated operational control centre, 3-of-5 release quorum queue, unified exam telemetry (`centreConnectivity`, `connectivitySources`, `releaseChannels`, `acknowledgementsCount`), non-trustee provisioning, and audit log monitoring (`/admin/*` routes retained solely as compatibility redirects with zero standalone `ADMIN` privileges).

```mermaid
flowchart TD
  Exam["One National Examination (All 500 Centres)"] --> Gen["T-3h: Unified 500-Paper Generation & IRT Fairness <=0.5"]
  Gen --> Freeze["Frozen Signed Commitment (SHA-256 + Ed25519)"]
  Freeze --> Dist["T-30m: Pre-Distribute AES-256-GCM Packages to All 500 Centres"]
  Dist --> Gate["At T: 3-of-5 Trustee Shamir Quorum + Trusted-Time Authority"]
  Gate --> Online["400 Connected Centres: ONLINE_API Release"]
  Gate --> Offline["100 Disconnected Centres: OFFLINE_SMS_COMPACT <=200B Release"]
```
