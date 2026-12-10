# PHASE 3 REPORT — Cybersecurity, Secure Distribution & Offline Delivery

## 1. Implemented Components
- **Threat Model & Protocol Spec:** [SECURITY.md](../SECURITY.md), [ARCHITECTURE.md](../ARCHITECTURE.md), [API_PHASE3.md](API_PHASE3.md) (`gp-release-v1`).
- **Database Migration (`0008_phase3_distribution_release_incidents`):** Added `CentreCredential`, `EncryptedPaperPackage`, `PaperDistribution`, `ReleasePolicy`, `ReleaseApproval`, `TrustedTimeAuthorization`, `ReleaseEnvelope`, `ReleaseEvent`, `CentreReleaseReceipt`, `SecurityIncident`, `LeakCase`, `LeakEvidence`, `LeakMatch`, `AttributionHypothesis`, `InvestigationReport`.
- **Centre Credential Lifecycle (`services/credentials/centre-credentials.ts`):** X25519 key enrolment, activation, rotation, revocation, and `500` active `DEV_ONLY` centre credentials provisioned in Supabase.
- **Paper Encryption & Signed Packages (`services/crypto/paper-package.ts`, `services/crypto/shamir.ts`):** 3-of-5 Shamir Secret Sharing over $GF(256)$, TTA-sealed time secret, X25519 ECDH + HKDF-SHA256 + AES-256-GCM per-paper encryption (excluding answer keys), and Ed25519-signed manifests.
- **Distribution & Acknowledgements (`services/distribution/distribution-service.ts`):** Distributes encrypted packages to all 500 centres (`ONLINE` and `OFFLINE`), with idempotent download and verification acknowledgements.
- **Trustee & Independent Trusted-Time Authority (`services/release/trustee-approval.ts`, `services/time-authority/tta-service.ts`):** 3-of-5 Shamir share reconstruction + independent `TTA` time gate (`now >= releaseTime`).
- **Compact Offline Release Payload (`services/release/compact-payload.ts`):** `119` bytes raw binary, `159` bytes Base64url, `163` bytes `GP1:` SMS-framed (`<= 200` bytes), bound to `examId`, `centreId`, `packageVersion`, and Ed25519 signature, with `SIMULATED_SMS_ADAPTER_DEMO_ONLY`.
- **Offline Storage, Web Crypto Decryption & Printing (`public/sw-offline.js`, `lib/offline/indexeddb.ts`, `lib/offline/webcrypto-decrypt.ts`, `app/centre/offline/page.tsx`):** Service worker shell caching (excluding `/api/`), IndexedDB package/key storage, pure browser Web Crypto Ed25519 + X25519 + HKDF + AES-GCM decryption, and white-background printable 90-question paper view without answer keys.
- **Security Incidents (`services/incidents/incident-service.ts`):** Incident creation and human review workflow (`/api/v1/incidents*`).

## 2. Verification & Measured Results
- **Unit Tests (`npm test`):** `39/39` passed (`0` failed), covering Shamir 3-of-5, `<= 200`-byte compact payload encoding/binding/signature checks, X25519+HKDF+AES-GCM round-trip, lifecycle transitions, fairness, and RBAC.
- **Typecheck (`npx tsc --noEmit`):** `0` errors.
- **Lint (`npm run lint`):** `0` errors (`1` pre-existing unused-var warning in `services/ingestion/synthetic-generator.ts`).
- **Production Build (`npm run build`):** Passed (exit code `0`).
- **Supabase E2E (`npm run phase3:e2e`):**
  - Run 1 (`task-1110`, prior to `.env` update): Successfully provisioned `500` active `CentreCredential`s, encrypted all `500` papers for exam `cmxhi5ee90000rkwej32wd3pd` (`501659ms`, `DEV-ONLY-PKG-ED25519-V1`), and distributed all `500` packages (`500` `PaperDistribution` rows).
  - Run 2 (`task-1143`, after `.env` changed at `20:04`): Blocked at `decryptQuestionContent` (`Error: Unsupported state or unable to authenticate data`) because `services/crypto/question-cipher.ts` derives its dev master key from `process.env.DATABASE_URL` when `QUESTION_ENCRYPTION_KEY` is unset, and `DATABASE_URL` in `.env` changed.

## 3. Remaining Blockers
1. **Question Bank Master Key Mismatch:** Set `QUESTION_ENCRYPTION_KEY` to the key (or restore the original Phase 1 `DATABASE_URL`) used to encrypt the 3,000 `Question` rows so `phase3:e2e` can complete Steps 5–7 end-to-end against Supabase.
2. **Production Keys & External TTA:** Production deployment requires configuring `QUESTION_ENCRYPTION_KEY`, `COMMITMENT_SIGNING_PRIVATE_KEY`, `PACKAGE_SIGNING_PRIVATE_KEY`, `TRUSTEE_SHARE_WRAP_KEY`, `TTA_SIGNING_PRIVATE_KEY`, and `TTA_SEAL_KEY` (and deploying `TTA` on an independent host/IAM boundary for true admin separation).
