# GHOST PAPER (`secured`)

End-to-end secure examination authoring, balanced IRT paper generation, threshold-gated cryptographic distribution, offline delivery, digital candidate assessment, and leak attribution platform built with **Next.js App Router**, **TypeScript**, **Prisma**, **Supabase PostgreSQL**, and **Clerk**.

## Architecture & Core Guarantees

- **Role-Isolated Multi-Portal UI:** Six distinct roles (`ADMIN`, `SETTER`, `TRUSTEE`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT`) enforced by server-side Clerk identity resolution (`lib/auth/auth-service.ts`), central RBAC (`lib/auth/permissions.ts`), and guarded Server Component layouts.
- **Fairness & Constrained Generation:** 500 unique 90-question papers (`9` from each of `10` topics, `<= 6` per setter) generated from a `3,000`-question encrypted bank across `40` setters, swap-optimised to spread `<= 0.5` expected marks at $\theta \in \{-1, 0, +1\}$ under 1PL IRT.
- **Cryptographic Release Protocol (`gp-release-v1`):**
  - Canonical SHA-256 + Ed25519 assignment commitments upon freeze.
  - Per-centre AES-256-GCM paper packages (answer keys stripped) keyed via `HKDF(K_trustee || K_time)` + centre X25519 ECDH.
  - 3-of-5 Shamir Secret Sharing over $GF(256)$ + Independent Trusted-Time Authority (`TTA`) gate (`t >= releaseTime`).
  - `119`-byte binary / `163`-byte `GP1:` offline release payload decrypted locally via Service Worker + IndexedDB + Web Crypto.
- **Student Digital Assessment & Evaluation:** Capacity-allocated centres, admit cards, fail-closed waiting room, server-enforced deadline, optimistic-revision answer persistence, manual/timeout submission, deterministic digital evaluation, CSV physical imports, and admin-controlled result publication.
- **Observability & Leak Forensics:** Non-secret `ApiRequestLog` telemetry (`/admin/request-logs`), advisory-locked SHA-256 hash-chained `AuditLog` (`/admin/audit-logs`), security incident triage (`/admin/incidents`, `/investigator`), and heuristic leak attribution across single/mixed papers (up to 3), setter origin, and decoys (`/investigator/leaks`).

## Quick Start

1. Copy environment variables and configure PostgreSQL (`DATABASE_URL`, `DIRECT_URL`) and Clerk keys:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies & run database migrations:
   ```bash
   npm install
   npx prisma migrate deploy
   ```
3. Provision baseline demo data (if initializing a fresh DB):
   ```bash
   npm run users:provision
   npm run centres:simulate
   npm run centres:credentials
   npm run students:seed-demo
   ```
4. Link your Clerk account as `ADMIN`:
   ```bash
   npm run admin:create -- --email <your-email> --name "<Your Name>" --clerk-id <user_...>
   ```
5. Start the application:
   ```bash
   npm run dev
   ```

## Verification Commands

- **Unit & Security Regression Tests:** `npm test`
- **Live Platform & DB Smoke Verification:** `npm run platform:e2e`
- **Admin & Trustee Live DB Verification:** `npm run admin-trustee:e2e`
- **Typecheck & Lint & Production Build:** `npx tsc --noEmit && npm run lint && npm run build`

## Documentation Index

- [Implementation Status & Audit Matrix](docs/IMPLEMENTATION_STATUS.md)
- [Architecture Specification](ARCHITECTURE.md)
- [Threat Model & Protocol (`gp-release-v1`)](SECURITY.md)
- [Hackathon Demonstration Script](docs/DEMO_SCRIPT.md)
- [Judge Technical Q&A](docs/JUDGE_QA.md)

## Known Limitations

- **Dev KMS Defaults:** Missing production keys (`QUESTION_ENCRYPTION_KEY`, `TTA_SIGNING_PRIVATE_KEY`, etc.) fall back to explicitly labeled development-only keys when `NODE_ENV !== "production"`; production rejects missing keys.
- **Legacy Question Envelope Key:** Decryption of the pre-seeded 3,000 `Question` rows requires matching the `QUESTION_ENCRYPTION_KEY` used at initial Phase 1 seed time (`409 QUESTION_KEY_MISMATCH` otherwise).
- **Single-Host TTA:** In local development, `TTA` runs inside the modular monolith; production deployment should run `services/time-authority/` under a separate host/IAM trust boundary.
