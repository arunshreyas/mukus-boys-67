# GHOST PAPER (`secured`) — Judge Demonstration Runbook

## 1. Automated Repeatable Full-Scale Run (< 3 minutes)
Run the isolated in-memory PostgreSQL integration test:

```bash
npm run centre-exam:isolated
```

**Expected output:**
- Provisions `500` centres, `25,000` workstation credentials (`50` per centre), `40` setters, `5` trustees, `1` investigator, and `500` centre operators.
- Simulates `400` connected and `100` disconnected centres (`seed: ghost-paper-connectivity-2026`).
- Generates and independently validates `500` distinct 90-question papers (`<= 0.5` IRT spread at `theta in {-1, 0, +1}`), freezes Ed25519 commitments, encrypts & distributes packages, tests early release denial, collects 3-of-5 trustee approvals, issues `163`-byte `GP1:` compact offline tokens, runs local LAN candidate sessions, syncs `SyncBundle`, grades centrally, and publishes `4` candidate results.

---

## 2. Live Interactive Demonstration Setup (~5 minutes)

### Required Environment Variables (`.env`)
- `DATABASE_URL` / `DIRECT_URL` (PostgreSQL / Supabase)
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY` (Clerk institutional staff sign-in)
- `QUESTION_ENCRYPTION_KEY` (64-char hex AES-256-GCM key)
- `TTA_SIGNING_PRIVATE_KEY` / `TTA_SECRET` (Trusted-Time Authority keys)
- For local LAN centre server (`npm run centre:local-server`):
  - `CENTRE_RUNTIME_OPERATOR_TOKEN` (>= 32 chars)
  - `CENTRE_RUNTIME_PRIVATE_KEY_FILE` (centre X25519 private key PEM)
  - `CENTRE_RUNTIME_PACKAGE_PUBLIC_KEY_FILE` (pinned Ed25519 package-signing public key PEM)

### Required Demonstration Accounts (Clerk Staff)
- **Trustees (5):** Kalpana Singh, Mukesh Singh, Saurabh Singh, Avinash Soni, Raj Mohan Mishra (`/trustee`)
- **Centre Operator:** any `CTR-001`..`CTR-500` operator (`/centre`)
- **Investigator:** `/investigator`
- *(Candidates do NOT use Clerk accounts.)*

### Start Central App, Demo Setup & Local Centre Servers

Run the one-command dev-only setup to provision centres, workstations, `400`/`100` simulation, schedule a short demo exam, generate/freeze/encrypt/distribute `500` papers, import `2` candidates per demo centre, and export both scoped bundles into `data/demo/`:

```bash
npm run demo:setup
```

Then launch the three processes in separate terminals:

```bash
# Terminal 1 — Central Next.js Application
npm run dev

# Terminal 2 — Representative Online Centre Runtime (port 4100)
CENTRE_RUNTIME_OPERATOR_TOKEN="demo-operator-token-at-least-32-chars" \
CENTRE_RUNTIME_PRIVATE_KEY_FILE="data/demo/online-centre-private.pem" \
CENTRE_RUNTIME_PACKAGE_PUBLIC_KEY_FILE="data/demo/package-signing-public.pem" \
npm run centre:local-server -- --bundle data/demo/online-centre-bundle.json --port 4100

# Terminal 3 — Representative Offline Centre Runtime (port 4101)
CENTRE_RUNTIME_OPERATOR_TOKEN="demo-operator-token-at-least-32-chars" \
CENTRE_RUNTIME_PRIVATE_KEY_FILE="data/demo/offline-centre-private.pem" \
CENTRE_RUNTIME_PACKAGE_PUBLIC_KEY_FILE="data/demo/package-signing-public.pem" \
npm run centre:local-server -- --bundle data/demo/offline-centre-bundle.json --port 4101
```

*(For connected centres retrieving packages automatically without pre-exporting, pass `--central-url http://127.0.0.1:3000 --exam-id <examId> --centre-token <token>`.)*

#### Single-Machine Simulated Testing vs. Real Disconnected LAN
- **Single-machine simulation:** Run all three processes on `127.0.0.1` (`3000`, `4100`, `4101`) using the seeded `400`/`100` connectivity state. Simulated `OFFLINE` status does not prove real network isolation.
- **Real multi-device disconnected LAN:** Run `npm run centre:local-server -- --host 0.0.0.0 --port 4101` on a dedicated centre LAN host with `CENTRE_RUNTIME_TLS_CERT_FILE` / `CENTRE_RUNTIME_TLS_KEY_FILE`, disconnect its upstream WAN/internet cable while keeping the local Wi-Fi/Ethernet switch active, and connect candidate PCs to `https://<lan-host>:4101/terminal`.

---

## 3. Step-by-Step Judge Walkthrough

1. **Schedule National Exam (`/trustee/exams`):** Sign in as a Trustee, schedule 1 national digital exam (`500` centres, `25,000` seats) with separate `releaseTime` (`T`), `startTime`, and `endTime`.
2. **Import Candidate Roster (`/trustee/exams/[id]`):** Paste CSV (`rollNumber,fullName,centreCode,seatNumber`). Test a duplicate roll number and `seatNumber = 51` to confirm validation rejection. Record the issued `resultLookupCode` values.
3. **Generate, Validate & Freeze (`/trustee/exams/[id]`):** Generate `500` unique papers, confirm IRT spread `<= 0.5` at `theta in {-1, 0, +1}`, freeze the SHA-256 + Ed25519 commitment, then click **Encrypt 500 packages** and **Distribute to 500 centres**.
4. **Stage Bundle (`/centre`):** Sign in as a Centre Operator, acknowledge SHA-256 checksum, and click **Export pre-distribution bundle**. Start `npm run centre:local-server` with that bundle.
5. **Simulate External Disconnect & Test Release Gate:** Disconnect external internet (or use an `OFFLINE` simulated centre) while keeping `localhost:4100` / LAN active. Attempt release before `T` -> verify `403` denial. Collect **3 of 5** Trustee approvals (`/trustee/approvals`), then at `>= T` request release:
   - Connected centre: `ONLINE_API`
   - Disconnected centre: `OFFLINE_SMS_COMPACT` (`163` wire bytes `GP1:` token, `<= 200` bytes).
6. **LAN Operator Unlock & Attendance (`http://127.0.0.1:4100/operator`):** Authenticate with `CENTRE_RUNTIME_OPERATOR_TOKEN`, paste the `GP1:` token to unlock the paper, confirm candidate attendance, and optionally demonstrate seat reassignment (`1..50`).
7. **Workstation Check-In & Exam (`http://127.0.0.1:4100/terminal`):** Authenticate the workstation with its per-device secret, check in with Roll Number + Full Name, verify early-start blocking before `startTime`, answer questions, **refresh the browser** to prove local `fsync` persistence, and submit.
8. **Reconnect Sync & Grading:** In `/operator`, click **Export sync batch**. Restore internet, upload the JSON in `/centre` (**Upload and reconcile submissions**). Re-upload the same file to show idempotent duplicate handling.
9. **Publish & Lookup Results + Leak Attribution:** Trustee publishes results (`/trustee/results`). Candidate retrieves topic-wise scores at `/terminal/results` using `Exam ID + Roll Number + Lookup Code`. Finally, open `/investigator/leaks` to submit synthetic leaked questions and inspect attribution hypotheses + uncertainty.

---

## 4. Troubleshooting & Simulated vs. Production Boundaries
- **Simulated in Prototype:** 400/100 connectivity split (`centres:simulate`), local dev `TTA` module, and simulated alternate channel (`GP1:` copy/paste) instead of live SMS gateway.
- **Production Requirements:** Independent TTA host/HSM custody, real SMS/satellite/out-of-band release channel, TLS certs on LAN hosts (`CENTRE_RUNTIME_TLS_CERT_FILE` / `KEY_FILE`), and load testing for 25,000 concurrent sessions.
- **Build Note:** Use `npx next build --webpack` if Turbopack encounters local filesystem socket errors.
