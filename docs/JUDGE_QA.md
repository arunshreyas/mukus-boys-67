# GHOST PAPER (`secured`) — Hackathon Judge Q&A

**1. What problem does GHOST PAPER solve?**
High-stakes examinations fail across four vectors: pre-release DB leaks, unfair paper variants across centres, connectivity blackouts at release time `T`, and post-leak attribution. GHOST PAPER combines constrained IRT paper generation, 3-of-5 Shamir + Independent Trusted-Time dual-key encryption, `<= 200`-byte offline unlock payloads, and heuristic forensic attribution.

**2. How is examination content protected before release?**
At rest, questions and answer keys are stored in separate AES-256-GCM envelopes (`services/crypto/question-cipher.ts`), and answer keys are stripped before creating centre paper packages (`services/crypto/paper-package.ts`). Each paper key $K_{\text{paper},c}$ binds HKDF over $K_{\text{trustee}} \parallel K_{\text{time}}$ and an ephemeral ECDH shared secret with the centre's X25519 public key.

**3. How does paper generation satisfy both fairness and constraints?**
`services/paper-generation/generator.ts` samples 9 questions from each of 10 topics (`90` total/paper), tracks per-setter caps (`<= 6`), rejects duplicate canonical sorted question sets, and runs swap optimisation over 1PL IRT probabilities $P(\theta, b) = 1 / (1 + e^{-(\theta - b)})$ until $\max E(\theta) - \min E(\theta) \le 0.5$ simultaneously at $\theta \in \{-1, 0, +1\}$. An independent validator (`batch-validator.ts`) re-verifies all 500 papers without trusting generator flags.

**4. What does fairness validation actually measure?**
It measures mathematical expected-score equivalence under the configured logistic model and dataset `difficulty` (`b`) values. Synthetic demo difficulty values demonstrate the mathematical algorithm and are explicitly labeled as synthetic rather than empirically calibrated item parameters.

**5. Why are both 3-of-5 trustees and an Independent Trusted-Time Authority (`TTA`) required?**
A 3-of-5 Shamir quorum prevents a single compromised admin or 2 colluding trustees from reconstructing $K_{\text{trustee}}$. However, Shamir alone cannot prevent all 5 trustees and centres from colluding before release time `T`. Splitting release derivation across $K_{\text{trustee}} \parallel K_{\text{time}}$ ensures release cannot succeed before `t >= releaseTime` as long as `TTA` remains outside the colluding group.

**6. How does offline centre unlock work in <= 200 bytes?**
Centres pre-download their AES-256-GCM paper package and Ed25519 manifest to IndexedDB before `T`. At `T`, the alternative channel delivers a `GP1:` framed compact payload (`119` raw bytes / `163` encoded bytes) binding `SHA256(examId)[0..8]`, `SHA256(centreId)[0..8]`, `packageVersion`, `expiresAt`, 32-byte centre release key material, and a 64-byte Ed25519 signature verified locally in browser Web Crypto (`lib/offline/webcrypto-decrypt.ts`).

**7. What happens if a centre loses all communication channels at `T`, or local storage is cleared?**
If every communication channel (internet + alternative SMS/relay) is simultaneously unavailable at `T`, no fresh release secret can arrive before `T` without pre-placing secrets at risk before `T`. If browser IndexedDB is cleared while offline after deadline, local decryption fails explicitly rather than showing corrupt papers.

**8. How are student timing, autosave, and integrity controls enforced?**
Exam deadline is `min(startedAt + durationMinutes, examEndTime)` evaluated on the server (`services/attempts/attempt-engine.ts`). Answers use optimistic revision concurrency (`expectedRevision`) with explicit retry feedback on failure. Tab visibility/fullscreen changes are logged as contextual human-review signals only — never automatic disqualification or webcam surveillance.

**9. What is the difference between Request Logs and Audit Logs?**
`ApiRequestLog` (`/admin/request-logs`) records HTTP traffic metadata (method, endpoint, status code, duration ms, actor role, outcome — never request bodies or tokens). `AuditLog` (`/admin/audit-logs`) records security-relevant domain decisions chained via PostgreSQL `pg_advisory_xact_lock` + SHA-256 hashes verified by `verifyAuditLogChain()`.

**10. What limitations remain for production deployment?**
1. In local single-host mode, `TTA` runs as a modular service boundary rather than a physically separate hardware/cloud host.
2. PostgreSQL hash chains detect row edits but require external anchoring to detect full-table truncation by a privileged DB superuser.
3. Legacy Phase 1 `Question` rows encrypted under the prior dev key require restoring `QUESTION_ENCRYPTION_KEY` or dev re-encryption.
