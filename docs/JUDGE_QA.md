# GHOST PAPER (`secured`) — Hackathon Judge Q&A

**1. Who administers Secured if there is no separate ADMIN account?**
Secured is governed by five independent trustees (`TRUSTEE`). Any active trustee can perform operational tasks (scheduling, paper generation, centre distribution, result publication, non-trustee onboarding, monitoring), while release strictly requires at least 3 of 5 independent trustee votes plus Trusted-Time Authority (`TTA`) time clearance. No single trustee can release papers alone, create extra voting trustees, suspend another trustee, or suppress investigator incidents.

**2. What happened to historical `ADMIN` audit records?**
`UserRole.ADMIN` holds zero active permissions (`ROLE_PERMISSIONS.ADMIN = []`, blocked by `LEGACY_ADMIN_RETIRED`), and the unlinked legacy account is `DISABLED`. Historical `AuditLog` rows keep their original `ADMIN` metadata untouched so the SHA-256 audit hash chain stays 100% verifiable without rewriting history.

**3. How is examination content protected before release?**
At rest, questions and answer keys use separate AES-256-GCM envelopes (`services/crypto/question-cipher.ts`), and answer keys are excluded from centre packages (`services/crypto/paper-package.ts`). Each paper key $K_{\text{paper},c}$ binds HKDF over $K_{\text{trustee}} \parallel K_{\text{time}}$ and an ephemeral ECDH secret with the centre's X25519 key.

**4. Can the trustee who scheduled and froze an exam approve release alone?**
No. A trustee's operational actions only prepare encrypted packages. Each trustee holds 1 of 5 Shamir secret shares, so at least 3 distinct trustees must sign the exact `(examId, commitmentHash, policyId)` AND the Independent Trusted-Time Authority (`TTA`) must verify `t >= releaseTime`.

**5. What happens if 3 trustees try to release early before `T`?**
Without $K_{\text{time}}$ from `TTA`, key derivation fails closed, an audit event is written, and a `SecurityIncident` is raised for the independent `INVESTIGATOR` role to review (trustees cannot dismiss or suppress incidents).

**6. How does offline centre unlock work in <= 200 bytes?**
Centres pre-download their AES-256-GCM package to IndexedDB before `T`. At `T`, a `163`-byte `GP1:` framed payload (`119` raw binary bytes) verified with `TTA` Ed25519 signatures unlocks local decryption in browser Web Crypto (`lib/offline/webcrypto-decrypt.ts`).

**7. What is the difference between Request Logs, Audit Logs, and Security Incidents?**
`ApiRequestLog` (`/trustee/request-logs`) records HTTP request telemetry (method, endpoint, status code, duration, role). `AuditLog` (`/trustee/audit-logs`) records domain security events chained with PostgreSQL `pg_advisory_xact_lock` + SHA-256 hashes. `SecurityIncident` alerts are visible read-only to trustees and triaged/resolved strictly by `INVESTIGATOR`.

**8. What limitations remain?**
1. In local single-host mode, `TTA` runs as an isolated software boundary rather than separate hardware/cloud IAM infrastructure.
2. PostgreSQL hash chains detect row edits but require external anchoring to detect superuser table truncation.
3. Pre-existing Phase 1 encrypted `Question` rows require the original `QUESTION_ENCRYPTION_KEY` (`409 QUESTION_KEY_MISMATCH` otherwise).
