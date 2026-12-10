# ARCHITECTURE.md — GHOST PAPER (`secured`)

## 1. System Overview
GHOST PAPER is a modular monolith built on **Next.js App Router**, **TypeScript**, **Prisma ORM**, **Supabase PostgreSQL**, and **Clerk**, designed for secure, fair, and offline-resilient examination delivery.

## Centre-based digital examination

One national examination binds 500 centres, 50 registered seats per centre and one 500-paper batch. Capacity is 25,000 seats. Registration, attendance, active sessions and submissions are separate counts. The 400 connected and 100 disconnected centres describe the release-time scenario. Heartbeat freshness can change during the sitting.

The central Next.js application handles staff identity, scheduling, rosters, paper generation, signed commitments, encrypted distribution, release, evaluation and publication. The centre LAN runtime serves the same candidate interface in both connectivity states. The central terminal entry directs candidates to their assigned workstation. Historical Clerk student data, exam attempts and physical result records remain readable through the data model.

### Centre setup

- Install the repository, Node.js and locked dependencies on the supervised centre host before the examination. Generate the Prisma client during setup. The LAN process compiles and serves its own terminal assets and runs without Clerk or PostgreSQL at the centre.
- Configure the runtime with its exam ID, centre code, central HTTPS origin and a dedicated credential scoped to the active centre and operator. The runtime polls for the bundle, verifies the signed package against its pinned public key, persists the bundle and acknowledges the package. Use protected file transfer for manual recovery. It contains candidate identifiers and names, credential hashes and ciphertext. The paper remains bound to its signed manifest and centre key.
- Set `CENTRE_RUNTIME_OPERATOR_TOKEN` to a random operator credential of at least 32 characters. Set `CENTRE_RUNTIME_PRIVATE_KEY_FILE` to the centre X25519 PKCS8 PEM and `CENTRE_RUNTIME_PACKAGE_PUBLIC_KEY_FILE` to the independently provisioned central package-signing public PEM. Never install a central signing private key or TTA secret on the centre server.
- For LAN access configure `CENTRE_RUNTIME_TLS_CERT_FILE` and `CENTRE_RUNTIME_TLS_KEY_FILE` with a certificate trusted by the registered workstations. The default loopback listener supports a single-machine demonstration.
- Run `node --import tsx scripts/centre-local-server.ts --bundle <bundle.json> --host <LAN-IP> --port 4100 --state <private-runtime.json>`. Use one runtime process per state file. Put the state on access-controlled, encrypted local storage. Provide a protected clock, service supervision, reliable local storage, power and a managed network.
- Open `/operator` to authenticate staff locally, apply the release token, confirm physical attendance and monitor synchronisation. Export sync batches for recovery. Open `/terminal` on each registered workstation and enter its individual device secret once per browser device session. Candidates then enter their roll number and name. The device session uses an HttpOnly, same-site cookie and HTTPS on the LAN.

### Release, time and reconciliation

The existing AES-256-GCM packages, Ed25519 manifests, centre X25519 keys, 3-of-5 Shamir quorum and TTA gate remain the release protocol. Connected runtimes poll for authorised compact material and verify and apply it on the server. Disconnected operators enter the same compact token encoding on the LAN runtime after receiving it through the alternate channel. The included TTA implementation still requires independent deployment and key custody for the collusion-resistance claim.

The LAN host checks release separately from start, uses its own clock for answer deadlines and detects backward movement relative to its last observed time. Protect the host clock against operator manipulation and incorrect forward jumps. Workstation countdowns use a server-time sample and a browser monotonic display clock. After a LAN process restart, the server can verify the stored token again and recover persisted answers. The operator reauthenticates the affected workstation browsers.

The prototype stores local state as an atomically replaced, fsynced JSON snapshot. Use a single writer. Local sync export transfers final submissions only. The central API checks batch binding, candidate assignment, paper and question versions, time window and repeat uploads. It flags discrepancies for review and evaluates with central answer keys. The runtime persists its final batch and retries upload until it receives a matching central receipt. Local audit data originates on a trusted centre host and cannot independently prove what happened while disconnected.

### Open acceptance items

- Managed offline question image distribution needs verification for papers that reference external asset files.
- Confirmed sync receipts are displayed centrally. Conflicts require human review. A crashed in-flight preparation job can require operator recovery.
- Seat reassignment is available centrally and in the LAN console before a candidate starts. Record centre-side moves centrally before uploading the affected submissions. The importer flags differences in seat assignments.
- An independently deployed TTA, approved alternate transport, workstation kiosk policy and actual disconnection drills require the deployment environment. The build and fixture tests alone do not establish these properties.

## Historical implementation phases

This section records earlier phases. The current centre-based workflow described above supersedes historical student registration, offline printing and physical result flows.

### Phase 1 — Foundation
- **Question Bank:** 3,000 validated Biology MCQs (`1,307` NEETPYQ + `1,693` `SYNTHETIC_DEMO_ONLY`), 10 topics (`BIO-01`–`BIO-10`, 300 each), 40 setters (75 each). Question content and answer keys are stored in separate AES-256-GCM JSONB envelopes (`services/crypto/question-cipher.ts`).
- **Identity & RBAC:** Clerk authentication mapped to five active application roles (`TRUSTEE`, `SETTER`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT`) with deny-by-default permissions (`lib/auth/permissions.ts`). Standalone `ADMIN` is retired (`ROLE_PERMISSIONS.ADMIN = []`) and consolidated into Five-Trustee Governance; see [docs/TRUSTEE_GOVERNANCE_ARCHITECTURE.md](docs/TRUSTEE_GOVERNANCE_ARCHITECTURE.md).
- **Centres & Connectivity:** 500 centres (`CTR-001`–`CTR-500`) with independent `ConnectivityStatus` (`ONLINE`, `OFFLINE`, `UNKNOWN`) and `ExamMode` (`DIGITAL`, `PHYSICAL`).
- **Audit Logging:** Hash-chained `AuditLog` serialised with PostgreSQL `pg_advisory_xact_lock` (`lib/audit/audit-log.ts`).

### Phase 2 — Examination Lifecycle, Generation & Fairness
- **State Machine:** `DRAFT -> SCHEDULED -> GENERATING -> GENERATED -> VALIDATING -> VALIDATED -> FROZEN -> ENCRYPTED -> DISTRIBUTED -> RELEASED -> IN_PROGRESS -> CLOSED` (plus `FAILED`, `CANCELLED`).
- **Durable Scheduler:** `GenerationJob` queue executed by `services/scheduler/generation-scheduler.ts` (`npm run scheduler:run -- --watch` in a supervised process, or a recurring invocation of `POST /api/v1/scheduler/run`).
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
