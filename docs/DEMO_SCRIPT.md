# GHOST PAPER (`secured`) — Hackathon Demonstration Script

## Governance Summary for Judges
> *"Secured is governed by five independent trustees. Individual trustees can manage examination operations, but examination release requires approval from at least three trustees and satisfaction of the Trusted-Time Authority and other security prerequisites. No individual trustee can independently authorise release."*

## Pre-Demo Readiness
Verify tests and live database state before presenting:
```bash
npm test
npm run users:validate
npm run platform:e2e
npm run dev
```
Open `http://localhost:3000`.

---

## Live Demo Flow (Consolidated Five-Trustee Architecture)
1. **Landing & Authentication (`/`)**:
   - Sign in with any of the **5 provisioned Trustee accounts** (`kalpana@gmail.com`, `mukubaby@yahoo.com`, `saurabh_coolboy@hotmail.com`, `avinash_vimal@gmail.com`, `rmm_bolona@zohomail.com`).
   - `/portal` immediately opens the unified **`/trustee`** Governance Control Centre. Legacy `/admin/*` URLs redirect safely to `/trustee/*` without granting extra privileges.
2. **Overview & Schedule (`/trustee` → `/trustee/exams`)**:
   - Click **Schedule examination**, set local date/time (displayed with your browser timezone and converted to UTC), mode (`DIGITAL` or `PHYSICAL`), and duration.
   - Click into `/trustee/exams/[id]` — the single central cockpit for the entire lifecycle.
3. **Generate, Validate & Freeze (`/trustee/exams/[id]` or `/trustee/generation`)**:
   - **Assign 500 centres** → **Generate & optimise 500 papers** (`90` unique MCQs/paper, `9`/topic, `≤ 6`/setter) → **Run independent validator** (spread $\le 0.5$ at $\theta \in \{-1, 0, +1\}$) → **Freeze & sign commitment** (SHA-256 + Ed25519).
4. **Encrypt, Distribute & Quorum Gate (`/trustee/release` & `/trustee/approvals`)**:
   - **Encrypt 500 packages** (`FROZEN → ENCRYPTED`) → **Distribute to 500 centres** (`ENCRYPTED → DISTRIBUTED`).
   - Point out the **Release prerequisites & blockers** panel: even the trustee who created and encrypted the exam **cannot** release it alone.
   - Submit **1** vote (**Sign & approve release**), then switch to 2 more Trustee accounts so quorum reaches **3/5**, and verify Trusted-Time Authority clearance at `t >= T`.
5. **Offline Centre Delivery (`/centre/offline`) & Online Student Exam (`/student`)**:
   - Show the `163`-byte `GP1:` offline unlock payload & printable 90-question paper without answer keys.
   - Show a `STUDENT` account completing onboarding (`Student ID / Roll Number`), enrolling on `/student/exams`, checking admit card & waiting room (`/student/exams/[id]`), answering & submitting in `/student/exam`, publishing results from `/trustee/results`, and inspecting topic breakdowns in `/student/results`.
6. **Observability & Forensics (`/trustee/request-logs`, `/trustee/audit-logs`, `/investigator`)**:
   - Show HTTP traffic (`ApiRequestLog`), tamper-evident SHA-256 `AuditLog` hash chain (`44+` verified entries including preserved historical `ADMIN` events), and `/investigator/leaks` attribution.
