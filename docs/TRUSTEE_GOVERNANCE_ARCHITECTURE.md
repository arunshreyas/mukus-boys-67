# GHOST PAPER (`secured`) — Consolidated Five-Trustee Governance Architecture

## 1. Governance Refactor Rationale & `AGENTS.md` Note
Originally, `AGENTS.md` Section 4 defined a six-role separation (`ADMIN`, `SETTER`, `TRUSTEE`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT`). By explicit directive from the project owner, **Secured** has been consolidated into a **five-role governance architecture**:
- **TRUSTEE** (5 fixed independent voting trustees): Operational examination governance, scheduling, centre management, generation, validation, freezing, encryption, distribution, results publication, non-trustee provisioning, observability, **and** individual 3-of-5 release approvals.
- **SETTER**: Own unfrozen question authoring, topic coverage, and previews.
- **CENTRE_OPERATOR**: Assigned centre heartbeats, encrypted package receipt, offline WebCrypto unlock, physical attendance, and CSV result upload.
- **INVESTIGATOR**: Security incident review, forensic audit/request logs, and leak attribution.
- **STUDENT**: Public registration, exam enrolment, admit cards, digital attempts, and published results.

### Legacy `ADMIN` Disposition
- `UserRole.ADMIN` is retained inside PostgreSQL/Prisma `enum UserRole` **exclusively for read-only historical compatibility** (`AuditLog` entries, hash chains, and foreign-key attribution), preventing hash-chain breakage or history rewriting.
- `ROLE_PERMISSIONS.ADMIN` is `[]` (zero active permissions), `assertActiveIdentity()` rejects `user.role === "ADMIN"` with `403 LEGACY_ADMIN_RETIRED`, and the legacy `admin@ghostpaper.local` account is `DISABLED` (`clerkId: null`).

---

## 2. Updated Permission Matrix

| Capability | `TRUSTEE` | `SETTER` | `CENTRE_OPERATOR` | `INVESTIGATOR` | `STUDENT` | `ADMIN` (Retired) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Schedule / configure / cancel unfrozen exams | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Generate, validate, freeze, encrypt, distribute | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Approve frozen commitment (1 vote per trustee, 3-of-5) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Bypass 3-of-5 quorum or `TTA` time-release gate | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| View question bank metadata (`questions:list_meta`) | ✅ | ✅ (own) | ❌ | ✅ | ❌ | ❌ |
| Edit own unfrozen questions / see answer key | ❌ (edit/key hidden) | ✅ | ❌ | ❌ | ❌ | ❌ |
| Manage all 500 centres / connectivity simulation | ✅ | ❌ | Own only | ❌ | ❌ | ❌ |
| Publish evaluated results | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Provision / suspend `SETTER`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Create / replace / suspend voting `TRUSTEE` identities | ❌ (`TRUSTEE_GOVERNANCE_PROTECTED`) | ❌ | ❌ | ❌ | ❌ | ❌ |
| View `ApiRequestLog` & `AuditLog` | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |
| Resolve `SecurityIncident` / submit `LeakCase` | ✅ (view; resolve audit) | ❌ | ❌ | ✅ | ❌ | ❌ |
| Take digital exams & view own published results | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ |

---

## 3. Security & Cryptographic Invariants Preserved
1. **No Unilateral Release:** An individual trustee can trigger `encrypt` or `distribute`, or cast **1** of the required **3** Shamir-bound approvals, but cannot reconstruct $K_{\text{trustee}}$ alone, impersonate another trustee, or bypass the Independent Trusted-Time Authority (`TTA`) before `T`.
2. **Five-Trustee Roster Integrity:** Trustees cannot create a 6th voting trustee, suspend a peer trustee, or re-link a peer trustee's Clerk ID via application APIs (`403 TRUSTEE_GOVERNANCE_PROTECTED`). Trustee bootstrapping and identity replacement require out-of-band infrastructure access (`npm run trustee:bootstrap`).
3. **Immutable Commitments & Hash Chains:** No trustee can edit frozen papers, override failed IRT validation, or modify/truncate `AuditLog` entries.
