# GHOST PAPER (`secured`) — Complete Implementation Status

**Branch:** `refactor/trustee-governance`
**Last Updated:** 2026-12-10

## 1. Governance & Product Architecture
Secured operates under a **Unified National Examination + Five-Trustee Governance model** (`TRUSTEE`, `SETTER`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT`):
- **One National Examination Across All 500 Centres:** Every newly scheduled `Exam` immediately assigns all `500` centres (`400` connected + `100` disconnected), generates `500` variants in one batch, validates IRT fairness across all `500` together, freezes one `AssignmentCommitment`, distributes encrypted packages to all `500`, and releases at `T` via `ONLINE_API` (connected) or `OFFLINE_SMS_COMPACT` (`<= 200` bytes, disconnected). Centre connectivity never partitions exams, fairness checks, or student eligibility (`ExamMode` stays strictly independent of network connectivity, and live `HEARTBEAT` telemetry stays distinct from `SIMULATION`).
- The standalone `ADMIN` application role is **retired** (`ROLE_PERMISSIONS.ADMIN = []`, `assertActiveIdentity` throws `403 LEGACY_ADMIN_RETIRED`, legacy `admin@ghostpaper.local` is `DISABLED`) while `UserRole.ADMIN` stays in the DB enum solely for read-only historical `AuditLog` compatibility.
- Operational examination governance (scheduling, generation, validation, freezing, encryption, distribution, results publication, non-trustee staff provisioning, and monitoring) is unified into `/trustee/*`, with compatibility `redirect()` stubs on `/admin/*`.
- Cryptographic release remains dual-gated by **3-of-5 independent `TRUSTEE` Shamir approvals** plus **Independent Trusted-Time Authority (`TTA`) clearance at $T$**.

## 2. Role & Portal Matrix
| Role | Guarded Portal | Status |
| :--- | :--- | :--- |
| **TRUSTEE** (5 fixed accounts) | `/trustee`, `/trustee/exams`, `/trustee/exams/[id]`, `/trustee/generation`, `/trustee/release`, `/trustee/results`, `/trustee/centres`, `/trustee/question-bank`, `/trustee/approvals`, `/trustee/commitments`, `/trustee/request-logs`, `/trustee/audit-logs`, `/trustee/incidents`, `/trustee/users`, `/trustee/settings` | Consolidated, Guarded & Verified |
| **SETTER** (40 accounts) | `/setter`, `/setter/coverage` | Preserved & Verified |
| **CENTRE_OPERATOR** (500 centres) | `/centre`, `/centre/offline`, `/centre/results` | Preserved & Verified |
| **INVESTIGATOR** (1 account) | `/investigator`, `/investigator/incidents/[id]`, `/investigator/leaks`, `/investigator/logs` | Preserved & Verified (retains exclusive incident resolution authority) |
| **STUDENT** (public registration) | `/student`, `/student/exams`, `/student/exams/[id]`, `/student/exam`, `/student/results`, `/student/profile` | Preserved & Verified |

## 3. Infrastructure & External Blockers
- **5 Linked Trustees Ready:** All 5 named Trustee accounts (`Kalpana Singh`, `Mukesh Singh`, `Saurabh Singh`, `Avinash Soni`, `Raj Mohan Mishra`) are active and Clerk-linked (`npm run trustee:bootstrap` handles future identity re-linking).
- **Legacy Question Encryption Key:** Pre-seeded Phase 1 `Question` rows fail closed (`409 QUESTION_KEY_MISMATCH`) unless the original `QUESTION_ENCRYPTION_KEY` is provided in `.env`.
- **Single-Host Dev TTA:** `services/time-authority/tta-service.ts` should be deployed behind an independent IAM/host boundary in production with explicit `TTA_SIGNING_PRIVATE_KEY` and `TTA_SEAL_KEY`.
