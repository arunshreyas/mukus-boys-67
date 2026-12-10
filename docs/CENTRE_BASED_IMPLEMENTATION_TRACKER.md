# Centre-based examination implementation tracker

## Architectural audit

The repository contained a national paper batch and common release commitment, plus a separate Clerk student lifecycle that supported public enrolment, remote attempts and physical delivery. The centre PWA could decrypt and print a paper independently of a shared exam server. Those assumptions conflicted with the requirement for a supervised digital examination at every centre.

Reviewed the repository instructions, architecture, Prisma schema and migrations, auth, trustee and centre portals, old student routes, scheduler, generation, encryption, release, service worker, attempt persistence, central evaluation and tests. The original slide deck and PS1 technical specification were absent from the available workspace. The fixed scenario in the refactor request and the existing project instructions guided this work.

## Implementation

| Area | Status |
| --- | --- |
| National scheduling | One exam with 500 assigned centres and 25,000 available seats. New schedules accept digital delivery. Connectivity can change independently. |
| Auth and historical records | Public registration and self-enrolment retired. Legacy student rows, attempts and result history preserved. Four staff roles. ADMIN has no operational permissions. |
| Workstations and roster | Additive migration, 50 per-centre seats, individual device credentials, scoped roster export, validated import, attendance confirmation and central seat reassignment. |
| LAN runtime | Standalone terminal and operator console, device browser sessions, operator-only unlock, pinned package signing key, local answer revisions, persistence and expiry handling. |
| Central sync and results | Operator exports final attempts and uploads after reconnecting. Scoped batch validation and discrepancy handling precede central evaluation and publication. |
| Cryptography and generation | Existing generation and release services retained. Centre package verification accepts a pinned public key. |
| Local operations | Documented supervised host, TLS, local storage and clock requirements. Production TTA independence and alternate channel remain deployment work. |

## Verification

- All 11 SQL migrations applied in an isolated in-memory PostgreSQL-compatible database.
- The full-scale integration run provisioned 500 centres, 25,000 workstation records and a 400/100 simulated connectivity split. It generated and independently validated 500 papers, froze and distributed the batch, exercised both release channels and ran two candidate sessions in each of two runtimes, and centrally evaluated and published all four candidate results. The compact token occupied 163 wire bytes.
- The 59-test suite passed, including invalid device and session checks, release versus start, failed local answer write, restart recovery and full-scale fairness constraints.
- Chromium rendered the LAN terminal and operator console with external DNS blocked. The browser smoke test verifies loading. The HTTP integration and unit tests exercise candidate actions and persistence.
- TypeScript and ESLint passed. ESLint reported three existing unused-symbol warnings. The production Webpack build passed. Turbopack failed while binding a build-worker socket.

Run `npm run centre-exam:browser` with `CHROME_BIN` set to a Chromium executable for the LAN browser smoke test. Run `npm run centre-exam:isolated` for the repeatable in-memory fixture. It creates a separate database with synthetic questions, accounts, centre records and workstations, then drives the centre service integration.

## Outstanding acceptance

- Exercise a real external uplink loss and reconnection while candidate workstations continue over the centre LAN. The integration connectivity states are simulated.
- Validate managed question assets offline, automatic sync with durable acknowledgements, automatic reconciliation of local seat changes and the central review UI for reported local audit events.
- Exercise the independent TTA deployment and approved alternate-channel delivery. Verify kiosk controls on installed workstation operating systems.
- No simultaneous 25,000-session load test has been run.
