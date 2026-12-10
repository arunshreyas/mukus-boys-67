# SECURITY.md — GHOST PAPER Threat Model & Release Protocol (`gp-release-v1`)

## 1. Security Objectives
GHOST PAPER (`secured`) enforces:
1. **Pre-release confidentiality:** No examination centre, trustee, or unprivileged user can read examination paper plaintext before the authorised release time $T$.
2. **Assignment integrity:** Frozen paper-to-centre mappings and question versions are committed via SHA-256 and Ed25519 signatures.
3. **Dual-control release:** Release requires both $\ge 3$ of $5$ distinct trustee approvals (cryptographically bound via 3-of-5 Shamir Secret Sharing over $GF(256)$) **and** an independent Trusted-Time Authority (`TTA`) authorisation issued only when $t_{\text{auth}} \ge T$.
4. **Offline availability:** Centres offline at $T$ can unlock their pre-downloaded encrypted package using a compact authenticated payload $\le 200$ bytes (`119` bytes binary, `159` bytes Base64url, `163` bytes `GP1:` framed) without Supabase, Clerk, or internet access.
5. **Accountability & incident detection:** All access decisions, failures, and anomalous events are recorded in a serialised hash-chained `AuditLog` and escalated to `SecurityIncident` records.

---

## 2. Assets & Trust Boundaries

| Asset | Sensitivity | Storage Location | Access Boundary |
|---|---|---|---|
| Question plaintext & answer keys | Critical | AES-256-GCM encrypted JSONB (`Question`) | Server-side encryption service; answers excluded from centre packages |
| Paper plaintext | Critical (until $T$) | Never stored plaintext in DB after encryption | Exists only transiently during generation/encryption and post-$T$ on authorised centre |
| Paper Content Key ($K_{\text{paper}}$) | Critical | Never stored raw; derived from $K_{\text{release},c}$ + centre ECDH secret | Derived only at centre after $T$ |
| Trustee Master Share ($K_{\text{trustee}}$) | Critical | Split into 5 Shamir shares ($k=3$); shares encrypted per trustee | Reconstructed only when $\ge 3$ trustees approve |
| Time-Release Key ($K_{\text{time}}$) | Critical | Held by Independent Trusted-Time Authority (`TTA`) | Released only when $t_{\text{TTA}} \ge T$ |
| Centre Private Key ($\text{priv}_c$) | High | Held by Centre Operator (outside central app DB in production; dev key store in dev) | Required alongside $K_{\text{release},c}$ to unwrap $K_{\text{paper}}$ |
| AuditLog hash chain | High | PostgreSQL `AuditLog` | Append-only via `pg_advisory_xact_lock`; external anchoring planned |

### Trusted vs. Untrusted Components
- **Trusted:**
  - Server-side Next.js API & cryptographic services (trusted during paper generation/encryption; declared insider risk in `AGENTS.md` Section 7).
  - Independent Trusted-Time Authority (`TTA`) (`services/time-authority/`), authenticated with its own `TTA_SIGNING_PRIVATE_KEY` and `TTA_API_SECRET`.
  - Pinned Ed25519 verification public keys embedded in signed package manifests.
- **Untrusted:**
  - Client browsers, local system clocks (`Date.now()` on centre machines), IndexedDB/Service Worker caches, SMS/offline transport channels, and external network links.

---

## 3. Distinction Between Security Mechanisms
- **Authentication:** Clerk session (`getCurrentUser()`) identifies human actors; never grants paper decryption capability alone.
- **Authorisation:** Server-side RBAC (`lib/auth/permissions.ts`) and object-level checks (`canAccessCentre`) enforce strict five-role boundaries (`TRUSTEE`, `SETTER`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT`; standalone `ADMIN` retired with zero permissions). Governance actions by a single `TRUSTEE` never bypass 3-of-5 release quorum or `TTA`.
- **Encryption:** AES-256-GCM authenticated encryption with unique 96-bit random IVs and domain-separated AAD.
- **Integrity Verification:** SHA-256 hashes over canonical manifests, ciphertexts, and assets.
- **Digital Signatures:** Ed25519 signatures over assignment commitments, package manifests, trustee approvals, time authorisations, and compact release payloads.
- **Trustee Approval:** Explicit signed `ReleaseApproval` records bound to `(examId, commitmentHash, policyId)`.
- **Threshold Cryptography:** 3-of-5 Shamir Secret Sharing over $GF(256)$ for $K_{\text{trustee}}$. (A DB row count alone is NOT threshold cryptography; Shamir reconstruction is required to derive $K_{\text{trustee}}$.)
- **Trusted-Time Authorisation:** Independent `TTA` verifies $t_{\text{TTA}} \ge T$ using server/authority time and releases signed $K_{\text{time}}$.
- **Audit Logging:** Hash-chained `AuditLog` + `SecurityIncident` escalation for anomalies.

---

## 4. Threat Matrix & Mitigations

| Threat | Mitigation | Residual Limitation |
|---|---|---|
| **Premature release attempt** | `TTA` refuses $K_{\text{time}}$ before $T$; `ReleaseOrchestrator` fails closed | If single host runs both app and `TTA` in dev, same infra admin has access (see Section 5) |
| **All 5 trustees + all 500 centres collude before $T$** | Without $K_{\text{time}}$ from `TTA`, $K_{\text{release},c}$ cannot be derived | Requires `TTA` to remain independent of colluding trustees/centres |
| **TTA compromise alone** | Without $\ge 3$ trustee shares ($K_{\text{trustee}}$), `TTA` cannot derive $K_{\text{release},c}$ | — |
| **Modified encrypted package** | AES-256-GCM auth tag + SHA-256 ciphertext hash + Ed25519 manifest signature reject tampering | — |
| **Cross-centre payload use** | Compact payload binds `SHA256(centreId)` + `K_release_centre` + centre X25519 ECDH secret | — |
| **Replay across exams/versions** | Payload binds `SHA256(examId)`, `packageVersion`, and `commitmentHash` | Repeated delivery of valid payload for same `(exam, centre)` is idempotent |
| **Manipulated local system clock** | `TTA` never reads client clock; offline payload signature is issued by `TTA`/Release Authority at $\ge T$ | Offline centre without any communication channel at $T$ cannot receive fresh payload |
| **Compromised Clerk session** | Clerk session alone cannot decrypt without centre private credential + release payload | Operator with both active session and centre private key after $T$ can print/copy paper |
| **Browser storage eviction / post-release copying** | Readiness checks detect missing IndexedDB packages; post-release copying/photography cannot be prevented by encryption | Documented physical-world limitation |

---

## 5. Cryptographic Release Protocol (`gp-release-v1`)

1. **Key Generation (at Encryption):**
   - Generate random 32-byte $K_{\text{trustee}}$ and split into 5 shares $(s_1..s_5)$ with threshold $k=3$ over $GF(256)$.
   - Obtain/derive exam-bound 32-byte $K_{\text{time}}$ from `TTA` (stored sealed by `TTA`, never in `EncryptedPaperPackage`).
   - For each centre $c$ with X25519 public key $\text{pub}_c$:
     - Derive $K_{\text{release},c} = \text{HKDF-SHA256}(\text{ikm}=K_{\text{trustee}} \| K_{\text{time}}, \text{salt}=\text{commitmentHash}, \text{info}=\text{"gp-release-v1|"}+\text{examId}+\text{"|"}+\text{centreId})$.
     - Generate ephemeral X25519 keypair $(\text{ephPriv}_c, \text{ephPub}_c)$ and compute $S_c = \text{X25519}(\text{ephPriv}_c, \text{pub}_c)$.
     - Derive paper encryption key $K_{\text{paper},c} = \text{HKDF-SHA256}(\text{ikm}=K_{\text{release},c} \| S_c, \text{salt}=\text{commitmentHash}, \text{info}=\text{"gp-paper-v1|"}+\text{paperId}+\text{"|v"}+\text{packageVersion})$.
     - Encrypt paper payload (without answer keys!) with AES-256-GCM under $K_{\text{paper},c}$, storing `ephPub_c`, `iv`, `authTag`, `ciphertext`, and signed manifest.
2. **Release (at $t \ge T$ with $\ge 3$ Trustee Approvals):**
   - Reconstruct $K_{\text{trustee}}$ from $\ge 3$ valid trustee shares.
   - Request $K_{\text{time}}$ from `TTA` (succeeds iff `now >= releaseTime`).
   - Compute $K_{\text{release},c}$ for the authorised centre $c$.
   - Deliver under the same policy via two connectivity-aware mechanisms (completely independent of `ExamMode` `PHYSICAL`/`DIGITAL`): `ONLINE_API` when `deriveEffectiveConnectivityStatus(centre)` is `ONLINE`/`UNKNOWN`, or `OFFLINE_SMS_COMPACT` (`<= 200` bytes) when `OFFLINE`.
3. **Compact Offline Payload (`119` bytes binary, `159` bytes Base64url, `163` bytes `GP1:` framed):**
   - Bytes `0`: `0x01` (version)
   - Bytes `1..8`: `SHA256(examId)[0..8]`
   - Bytes `9..16`: `SHA256(centreId)[0..8]`
   - Bytes `17..18`: `packageVersion` (`uint16be`)
   - Bytes `19..22`: `issuedAtUnix` (`uint32be`)
   - Bytes `23..54`: $K_{\text{release},c}$ (32 bytes)
   - Bytes `55..118`: Ed25519 signature over bytes `0..54` (64 bytes)

---

## 6. Deployment & Demo Limitations
- **Demonstration Keys:** In non-production / hackathon environments without KMS/HSM, deterministic or generated development keys are explicitly marked `isDevKey: true` (`DEV-ONLY-*`) and stored outside Git.
- **Single-Host Trust Boundary:** In local/Vercel monolith deployment, `TTA` runs as an isolated module (`services/time-authority/`) with separate credentials (`TTA_SIGNING_PRIVATE_KEY`, `TTA_SECRET`). For true administrative separation in production, deploy `TTA` on an independent host/cloud account outside exam-admin IAM.
