# GHOST PAPER (`secured`)

Secured is governed by **five independent trustees**. Individual trustees can manage examination operations, scheduling, paper generation, distribution, and observability, but examination release requires approval from **at least three of five trustees** (Shamir Secret Sharing over $GF(256)$) and satisfaction of the **Independent Trusted-Time Authority (`TTA`)** at release time $T$. No individual trustee can independently authorise release.

## Architecture & Five-Role Model

- **TRUSTEE** (`5` fixed voting accounts): Consolidated operational examination governance (`/trustee/*`) **and** individual 1-of-5 cryptographic release approvals (`/trustee/approvals`). Cannot create/suspend voting trustees or bypass 3-of-5 quorum or `TTA`.
- **SETTER** (`40` provisioned accounts): Unfrozen question authoring and topic coverage (`/setter/*`).
- **CENTRE_OPERATOR** (`500` centres `CTR-001`–`CTR-500`): Heartbeats, encrypted package receipt, `<= 200`-byte offline `GP1:` unlock, registered workstations, candidate attendance and post-exam synchronisation (`/centre/*`).
- **INVESTIGATOR**: Security incident investigation, correlated log inspection, and heuristic leak attribution (`/investigator/*`).
- **STUDENT**: Historical records. Current candidates use the supervised LAN terminal and secure published-result lookup.
- *(Legacy `UserRole.ADMIN` holds zero active permissions and is retained solely as a disabled historical database enum value for tamper-evident `AuditLog` compatibility.)*

## Core Security Guarantees
- **Pre-release confidentiality:** AES-256-GCM encrypted question envelopes + answer keys stripped from centre packages; paper key $K_{\text{paper},c}$ derives via `HKDF(K_trustee || K_time)` + Centre X25519 ECDH.
- **Fairness & Constraints:** 500 unique 90-question papers (`9` per topic across `10` topics, `<= 6` per setter) generated from `3,000` active questions, swap-optimised to spread `<= 0.5` marks at $\theta \in \{-1, 0, +1\}$.
- **Assignment Integrity:** Canonical SHA-256 manifest + Ed25519 signature created upon freeze.
- **Offline Delivery:** `119`-byte binary / `163`-byte `GP1:` release payload verified locally by the centre LAN server.
- **Accountability:** Distinct non-secret `ApiRequestLog` (`/trustee/request-logs`) and advisory-locked SHA-256 hash-chained `AuditLog` (`/trustee/audit-logs`).

## Quick Start

1. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
2. Run migrations:
   ```bash
   npx prisma migrate deploy
   ```
3. Provision the existing bank, staff, centre credentials and workstations using the [demonstration runbook](docs/DEMO_SCRIPT.md).
4. Start the central application and the supervised preparation worker in separate shells:

   ```bash
   npm run dev
   npm run scheduler:run -- --watch
   ```

5. Schedule the sitting in **Trustee → Examinations**. The worker prepares the 500 papers at the scheduled time. Centre runtimes independently stage their encrypted packages, retrieve authorised release material and reconcile submissions. The runbook contains the commands for two isolated local instances and the offline token relay.

## Verification Commands
- **Unit & Security Regression Tests:** `npm test`
- **User Provisioning Validation:** `npm run users:validate`
- **Live Platform & DB Smoke Audit:** `npm run platform:e2e`
- **Trustee & Request Log E2E:** `npm run admin-trustee:e2e`
- **Typecheck, Lint, Build:** `npx tsc --noEmit && npm run lint && npm run build`

## Documentation Index
- [Consolidated Five-Trustee Governance Architecture](docs/TRUSTEE_GOVERNANCE_ARCHITECTURE.md)
- [Implementation Status](docs/IMPLEMENTATION_STATUS.md)
- [Product Audit Tracker](docs/AUDIT_TRACKER.md)
- [Threat Model & Protocol (`gp-release-v1`)](SECURITY.md)
- [Hackathon Demonstration Script](docs/DEMO_SCRIPT.md)
- [Judge Technical Q&A](docs/JUDGE_QA.md)
