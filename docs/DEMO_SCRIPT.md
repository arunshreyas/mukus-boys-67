# GHOST PAPER (`secured`) — Hackathon Demonstration Script

## Governance Summary for Judges
> *"Secured is governed by five independent trustees. Individual trustees can manage examination operations, but examination release requires approval from at least three trustees and satisfaction of the Trusted-Time Authority and other security prerequisites. No individual trustee can independently authorise release."*

## Pre-Demo Readiness
Verify tests and live database state before presenting:
```bash
npm test
npm run users:validate
npm run platform:e2e
npm run unified:e2e
npm run dev
```
Open `http://localhost:3000`.

---

## Live Demo Flow (Unified National Examination + Five-Trustee Governance)
1. **Landing & Authentication (`/`)**:
   - Sign in with any of the **5 provisioned Trustee accounts** (`kalpana@gmail.com`, `mukubaby@yahoo.com`, `saurabh_coolboy@hotmail.com`, `avinash_vimal@gmail.com`, `rmm_bolona@zohomail.com`).
   - `/portal` immediately opens the unified **`/trustee`** Governance Control Centre. Legacy `/admin/*` URLs redirect safely to `/trustee/*` without granting extra privileges.
2. **Schedule ONE National Exam (`/trustee` → `/trustee/exams`)**:
   - Click **Schedule national examination**, set local date/time (e.g., 25th at `09:00` release, `09:30–12:30` sitting, `180` mins).
   - Creating the exam **automatically binds all `500` active centres (`400` connected + `100` disconnected)** to that single exam ID — no separate online/offline exams are created.
   - Open `/trustee/exams/[id]` — notice the cockpit displays `500` centres, `Live HB vs Simulation` connectivity source counts, distribution progress, `3-of-5` quorum, `TTA` gate, `ONLINE_API` vs `OFFLINE_SMS_COMPACT` release channels, and acknowledgements.
3. **Generate, Validate & Freeze (`/trustee/exams/[id]` or `/trustee/generation`)**:
   - **Generate & optimise 500 papers** (`90` unique MCQs/paper, `9`/topic, `≤ 6`/setter) → **Run independent validator** (fairness spread $\le 0.5$ across ALL `500` papers together at $\theta \in \{-1, 0, +1\}$) → **Freeze & sign commitment** (SHA-256 + Ed25519).
4. **Encrypt, Distribute & Unified Quorum Gate (`/trustee/release` & `/trustee/approvals`)**:
   - **Encrypt 500 packages** (`FROZEN → ENCRYPTED`) → **Distribute to 500 centres** (`ENCRYPTED → DISTRIBUTED`) before `T - 30m` so both connected and subsequently disconnected centres cache packages beforehand.
   - Submit **1** vote (**Sign & approve release**), then switch to 2 more Trustee accounts so quorum reaches **3/5**, and verify Trusted-Time Authority clearance at `t >= T`.
5. **Two Release Delivery Mechanisms (`/centre` & `/centre/offline`) + Student Enrolment (`/student`)**:
   - At `T`, connected centres request `ONLINE_API` release while disconnected centres receive the **`163`-byte `GP1:`** compact SMS token (`<= 200` bytes) and decrypt locally in `/centre/offline` — **both for the exact same `examId` and frozen commitment**.
   - Show a `STUDENT` account enrolling in the same national examination on `/student/exams` regardless of centre connectivity.
6. **Observability & Forensics (`/trustee/request-logs`, `/trustee/audit-logs`, `/investigator`)**:
   - Show HTTP traffic (`ApiRequestLog`), tamper-evident SHA-256 `AuditLog` hash chain (`44+` verified entries including preserved historical `ADMIN` events), and `/investigator/leaks` attribution.
