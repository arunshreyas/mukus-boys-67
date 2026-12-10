# GHOST PAPER (`secured`) — Hackathon Demonstration Script

## Pre-Demo Verification
1. Link your Admin Clerk user ID (one-time):
   ```bash
   npm run admin:create -- --email arunshreyasbhattiprolu10@gmail.com --name "Arun" --clerk-id user_3NHx3NhFRe30wb5eCMZmec9bMmv
   ```
2. Verify live database & tests before walking on stage:
   ```bash
   npm test
   npm run platform:e2e
   npm run dev
   ```
3. Open `http://localhost:3000`.

---

## Short Demo (3–5 Minutes for Initial Judging)
1. **The Problem (`/`)**: Explain why centralized exam distribution breaks: one leaked DB dump or early admin release leaks all 500 centres; meanwhile 20% of centres lose network connectivity at release time `T`.
2. **Admin Control Centre (`/admin`)**:
   - Show `/admin` metrics (`3,000` encrypted questions across `10` topics / `40` setters, `500` registered centres with `400` online / `100` offline simulation).
   - Open `/admin/generation` on `Phase 2 E2E Exam`: show `500` distinct papers, `45,000` assignments, IRT expected-score spreads `<= 0.5` at $\theta \in \{-1, 0, +1\}$, and Ed25519 signed assignment commitment.
3. **Release Gate & Quorum (`/admin/release` + `/trustee`)**:
   - Click **Encrypt 500 packages** -> **Distribute to 500 centres**. Show the **BLOCKED / GATED** banner explaining why neither Admin nor Trustees can release early without `3/5` Trustee approvals **and** Independent Trusted-Time Authority (`TTA`) at `t >= T`.
   - Log into `/trustee` with 3 of the 5 Trustees (`Kalpana Singh`, `Mukesh Singh`, `Saurabh Singh`, `Avinash Soni`, `Raj Mohan Mishra`) -> inspect commitment -> click **Sign & approve release**.
4. **Offline Resilience (`/centre/offline`)**:
   - Show the pre-downloaded AES-256-GCM package stored in IndexedDB (`checkOfflineStorageReadiness`), toggle network off in DevTools, and demonstrate the `<= 200`-byte (`163`-byte `GP1:`) offline release payload format.
5. **Observability & Forensics (`/admin/request-logs`, `/admin/audit-logs`, `/investigator`)**:
   - Contrast **Request Logs** (`ApiRequestLog` HTTP telemetry) with **Audit Trail** (`AuditLog` SHA-256 hash chain verification).
   - Open `/investigator/leaks` to show multi-source (up to 3 papers), setter-origin, and decoy attribution with explicit heuristic caveats.

---

## Extended Technical Walkthrough (Full Lifecycle)
1. **Schedule (`/admin/exams`)**: Create a new exam, assign 500 centres, view Calendar & List views, open `/admin/exams/[id]` central cockpit.
2. **Setter Workbench (`/setter` & `/setter/coverage`)**: Create/edit an unfrozen MCQ (`MathML`, `HTML`, `TEXT` blocks), show frozen modification rejection (`409`) and setter coverage matrix (`75` items across `10` topics).
3. **Student Journey (`/student` -> `/student/exams` -> `/student/exams/[id]` -> `/student/exam` -> `/student/results`)**:
   - Complete profile (`/student/profile`), enroll (`DIGITAL`), inspect admit card + waiting-room TTA gate + instruction acknowledgement (`/student/exams/[id]`).
   - Show fail-closed waiting room before `T`, then start exam at `T`, select answers with optimistic save/retry + palette + confirm modal, submit idempotently, publish via `/admin/results`, and verify published topic breakdown in `/student/results`.
4. **Security Failure Paths**:
   - Premature release attempt -> denied & logged to `AuditLog` + `SecurityIncident`.
   - Student attempting `/admin` or Trustee attempting `/admin/users` -> server-side `403` isolation.
