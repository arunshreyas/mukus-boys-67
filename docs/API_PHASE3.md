# Phase 3 API Reference — Credentials, Encryption, Distribution, Release & Incidents

All routes live under `/api/v1`, validate inputs with Zod, enforce Clerk + RBAC (`lib/auth/auth-service.ts`), log to the hash-chained `AuditLog`, and return the standard error envelope `{ error: { code, message, requestId } }`.

## Centre Credentials
- `GET /api/v1/centres/:id/credentials` (`ADMIN` or own `CENTRE_OPERATOR`) — lists `CentreCredential` metadata (never private keys).
- `POST /api/v1/centres/:id/credentials` (`ADMIN`) — enrolls/activates a new X25519 SPKI PEM public key (`activateImmediately`, `isDevKey`).
- `POST /api/v1/centres/:id/credentials/:credentialId/revoke` (`ADMIN`) — revokes a credential with `reason`.

## Encryption & Distribution
- `POST /api/v1/exams/:id/encrypt` (`ADMIN`) — verifies frozen `AssignmentCommitment`, generates 3-of-5 Shamir `K_trustee` + `TTA`-sealed `K_time`, encrypts all 500 papers with AES-256-GCM + X25519 ECDH (excluding answer keys), signs manifests with Ed25519, and transitions `FROZEN -> ENCRYPTED`.
- `POST /api/v1/exams/:id/distribute` (`ADMIN`) — creates `AVAILABLE` `PaperDistribution` records for all 500 centres (online and offline) and transitions `ENCRYPTED -> DISTRIBUTED`.
- `GET /api/v1/exams/:id/distribute` (`ADMIN`) — returns distribution status counts (`PENDING`, `AVAILABLE`, `DOWNLOADING`, `DOWNLOADED`, `VERIFIED`, `FAILED`).
- `GET /api/v1/centres/me/package/:examId` (`CENTRE_OPERATOR`, own centre only) — downloads encrypted package + signed manifest and marks `DOWNLOADED`.
- `POST /api/v1/centres/me/package/:examId/acknowledge` (`CENTRE_OPERATOR`, own centre only) — idempotently marks `VERIFIED` or `FAILED`.

## Trustee Approval, Release & Receipts
- `GET /api/v1/exams/:id/release-status` (`TRUSTEE`, `ADMIN`, `CENTRE_OPERATOR`) — non-secret release metadata, commitment hash, fairness pass status, distribution readiness, and approval count (never question plaintext).
- `POST /api/v1/exams/:id/approvals` (`TRUSTEE`) — submits Ed25519-signed approval bound to `(examId, commitmentHash)`.
- `POST /api/v1/exams/:id/release` (`CENTRE_OPERATOR`, own centre only) — enforces 3-of-5 Shamir reconstruction + `TTA` time gate (`now >= releaseTime`), returns compact `<= 200`-byte `GP1:` release payload (`119` bytes binary, `163` bytes framed).
- `POST /api/v1/centres/me/release-receipt/:examId` (`CENTRE_OPERATOR`, own centre only) — records offline/online decryption and printed copy count.

## Security Incidents
- `GET /api/v1/incidents` (`ADMIN`, `INVESTIGATOR`) — paginated `SecurityIncident` list filterable by `status`, `severity`, `examId`.
- `PATCH /api/v1/incidents/:id` (`ADMIN`, `INVESTIGATOR`) — human review resolution (`INVESTIGATING`, `RESOLVED`, `DISMISSED`).
