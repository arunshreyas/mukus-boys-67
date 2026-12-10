# Phase 1 — Foundation Validation Report

**Status:** **PASSED**  
**Database:** Supabase PostgreSQL (verified against live persisted rows)

## 1. Question Bank Integrity (`npm run db:validate`)
- **17/17 checks passed** ([QUESTION_BANK_AUDIT.md](QUESTION_BANK_AUDIT.md)):
  - Active unique questions: **3,000** (`1,307` NEETPYQ + `1,693` `SYNTHETIC_DEMO_ONLY`)
  - Topics: **10** (`BIO-01`–`BIO-10`), **300** questions each
  - Setters: **40**, **75** questions each, all **400** `(setter, topic)` cells in `[7, 8]`
  - Topic mean difficulty spread: `0.062` (synthetic IRT `b` values; not empirically calibrated)
  - Invalid difficulty / answer keys / options / FKs / content / markup / assets / leaks: **0**

## 2. User & Identity Infrastructure (`npm run users:validate`)
- **7/7 checks passed:**
  - `ADMIN`: **1** | `SETTER`: **40** | `TRUSTEE`: **5** | `CENTRE_OPERATOR`: **500** | `INVESTIGATOR`: **1** (Total: **547**)
  - Unlinked synthetic identities with `clerkId`: **0**
  - Centre operators without assigned centre: **0**

## 3. Centre Infrastructure & Connectivity (`npm run centres:validate`)
- **6/6 checks passed:**
  - Total centres: **500** (`CTR-001`–`CTR-500`)
  - Simulated `ONLINE`: **400** | Simulated `OFFLINE`: **100** | `UNKNOWN`: **0**
  - Duplicate centres: **0** | Missing operator assignments: **0**
  - Note: Demo public keys are stored on `Centre`; full cryptographic private-key credential enrolment is deferred to Phase 3.

## 4. Audit Logging & External Blockers
- `lib/audit/audit-log.ts` uses PostgreSQL advisory lock `pg_advisory_xact_lock(74829104)` to serialise hash-chain appends across concurrent requests.
- `lib/audit/verify-chain.ts` provides `verifyAuditLogChain()` (noting DB-only hash chains cannot prevent privileged DB truncation without external anchoring).
- **External configuration needed for live production:** `CLERK_WEBHOOK_SIGNING_SECRET`, `BOOTSTRAP_ADMIN_CLERK_ID` (or manual `npm run admin:create`).
