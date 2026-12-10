<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->
AGENTS.md — GHOST PAPER
0. Mission and authority
You are the engineering agent for GHOST PAPER, a 24-hour cybersecurity hackathon prototype: a secure, resilient, traceable examination ecosystem for fair assessment, controlled information disclosure and intelligent leak attribution. Build an actual end-to-end working system, not a dashboard with fabricated security claims. The team knows full-stack web development; keep the implementation understandable and demonstrable.

Source of requirements: VertechX14_problem statement.pptx, slides 3–7, especially slide 6 speaker notes. The original PS1 technical specification is referenced but not available in the supplied materials. Obtain it from organisers; treat any conflicting official requirements as authoritative. Independent trusted time service and simulated SMS are proposed clarifications, not confirmed permissions. Everything below beyond the fixed conditions is a proposed engineering decision, subject to team review.
1. Non-negotiable acceptance criteria
- 500 examination centres; 100 (20%) offline at release time.
- 3,000 questions, 10 topics, 40 setters, exactly 75 questions per setter.
- 500 distinct centre-specific papers, each with 90 unique questions, exactly nine per topic, one mark each, at most six from any setter.
- For each ability theta in {-1,0,+1}, expected score spread across all 500 papers must be <=0.5 marks. P(correct)=1/(1+exp(-(theta-b))).
- Release requires valid centre credentials and at least three of five distinct trustees. Even all trustees and centres together must not decrypt before T under explicitly declared trust assumptions.
- Offline release payload at T must be <=200 bytes. Measure actual transmitted encoding, not an estimated object size.
- Assignment integrity must detect retrospective manipulation.
- Investigate leaks of 20–90 questions, up to three source papers, setter memory or fabricated material; support up to 10% edited words and 20% decoys. Communicate uncertainty.
- Never silently relax constraints. Return explicit failure with diagnostics if generation or release is impossible.
2. Scope and priorities
P0: identities, question bank, generation/fairness, encrypted distribution, trustee and time release, offline retrieval, signed commitments, leak investigation, tests. P1: security monitoring, incident review, operational dashboards and exports. All 500 centres administer digital exams locally, including the 100 centres without external internet at release. Each centre has 50 registered workstations. Candidate access is limited to their verified exam, centre and assigned seat. Do not implement webcam surveillance, gaze tracking, automatic cheating accusations or automatic police reporting. Tab visibility events, if implemented, are non-conclusive and require human review.
3. Stack and architecture
Preferred stack: Next.js App Router, TypeScript strict mode, Tailwind, shadcn/ui, Clerk, Prisma, Neon PostgreSQL, Zod, Node crypto, Web Crypto, IndexedDB (Dexie optional), service worker, Recharts. Use reviewed libraries for cryptography; do not invent cryptographic primitives. Keep server-only modules separate from client components. Use a modular monolith for the hackathon; isolate the independent release authority as a separate trust boundary, not merely a route with the same administrator credentials. Deployment on Vercel is proposed; use a separate worker or bounded jobs if generation exceeds hosting limits. Do not assume persistent SSE connections are supported by the host; polling is an acceptable fallback.

Suggested layout:
app/(auth)/
app/(admin)/admin/
app/(setter)/setter/
app/(trustee)/trustee/
app/(centre)/centre/
app/(investigator)/investigator/
app/terminal/
app/api/v1/
components/ui/
components/features/
lib/auth/
lib/db/
lib/validation/
services/paper-generation/
services/fairness/
services/crypto/
services/release/
services/audit/
services/investigation/
lib/offline/
prisma/
tests/unit/
tests/integration/
tests/e2e/
docs/
Inspect the existing repository first. Adapt paths to its conventions rather than creating duplicate implementations.
4. Identity and authorisation
One API, individual identities. Human users authenticate with Clerk sessions; no shared API key. Staff roles are SETTER, TRUSTEE, CENTRE_OPERATOR and INVESTIGATOR. ADMIN is retired. Keep historical STUDENT records and use a restricted candidate session for new examinations. Assign roles server-side through authorised provisioning. Never trust a client-supplied role, centre ID or user ID. Check object-level permissions on every sensitive operation. A centre has a unique identity and registered public key; keep its private key outside central storage. Distinguish authentication credentials from encryption keys and trustee shares. Do not embed server secrets in NEXT_PUBLIC variables.
Role	Allowed	Not allowed
Trustee governance	Configure exams, provision staff, initiate generation, view operational metadata	Independently release papers or read unrestricted plaintext
Setter	Create and review own questions before freeze	Read other setters' questions or final assignments
Trustee	Approve a specific frozen exam commitment	Read papers or impersonate other trustees
Centre operator	Stage own encrypted paper and roster, verify attendance, operate the centre LAN and synchronise submissions	Access other centres' papers or rosters
Investigator	Submit evidence and review authorised investigation results	Change historical assignments or release keys
Student	Access own released attempt and submit answers	Read answer keys or other attempts


Privileged service identities are separate from human roles. Enforce least privilege at service and database boundaries. Deny by default. Record access decisions without recording secrets.
5. Data model
Use UUID/CUID identifiers, UTC timestamps, foreign keys and explicit uniqueness constraints. Proposed entities:
- User: id, clerkId unique, email, name, role, centreId nullable, status, createdAt.
- Centre: id, code unique, name, registeredLocation, publicKey, keyVersion, lastHeartbeatAt, status. Connectivity is derived from heartbeat freshness; distinguish unknown from offline.
- Topic: id, name unique.
- Question: id, topicId, setterId, difficulty Float, encryptedContent, version, status, createdAt. Content includes prompt, options and answer; expose answer only to authorised evaluation services. Validate difficulty finite and options consistent. Freeze versions used by papers.
- Exam: id, name, startsAt, endsAt, releaseAt, status, generationVersion, commitmentRoot. Validate release/start/end ordering according to configured policy.
- Paper: id, examId, centreId, setName, status, encryptedContent, encryptionMetadata, keyReference, assignmentHash, signature, createdAt. Unique(examId, centreId); never store raw release keys here.
- PaperQuestion: paperId, questionId, questionVersion, position. Unique(paperId,questionId), unique(paperId,position). Treat mapping as sensitive and immutable after freeze; it can reveal a paper even without its ciphertext. Restrict access accordingly.
- ReleaseApproval: examId, trusteeId, commitmentRoot, signature, approvedAt. Unique(examId,trusteeId) for a frozen version. Approval must be bound to the exact exam/version and cannot be replayed for another exam.
- AuditLog: id, requestId, actorId nullable, centreId nullable, action, resourceType, resourceId, outcome, timestamp, reasonCode, previousHash, entryHash. Never log raw tokens, answers, question text, keys or request bodies by default.
- SecurityIncident: id, auditLogId, severity, reasonCode, status, reviewedBy, resolution, timestamps.
- LeakCase: id, examId, submittedBy, evidenceReference, evidenceHash, status, createdAt.
- LeakMatch: id, caseId, candidateType, candidateIds, matchedQuestionIds, score, evidence, limitations, algorithmVersion.
- Optional ExamAttempt: id, studentId, paperId, startedAt, deadline, submittedAt, status, score; unique(studentId, examId) if examId included.
- Optional StudentAnswer: attemptId, questionId, selectedOption, answeredAt; unique(attemptId,questionId).
Use migrations, not destructive schema resets. Use synthetic data only for demos. Keep release material outside ordinary database access. Index question topic/setter, paper exam/centre, audit timestamp/actor, and paper-question reverse lookup. Use transactions for freeze, assignment creation and state transitions. A database flag is not a cryptographic control.
6. Paper generation engine
Inputs: frozen question versions, centre IDs, exam config, difficulty values. Outputs: assignments, fairness report, generation metadata, failure diagnostics. Generate before release so all centres can pre-download encrypted packages. Exact generation schedule is configurable; do not assume all centres will be online at T.

Algorithm: validate bank counts and topic availability; build topic pools; construct candidate papers with nine items per topic while tracking setter counts; compute expected scores at all three ability points; use bounded retries and constraint-preserving swaps or an optimisation solver to minimise spread; ensure unique canonical sorted question-ID sets; prefer lower overlap as a secondary objective only after hard constraints pass. Validate globally before committing. Use a reproducible seed for synthetic test runs; production randomness must be appropriately unpredictable. Never publish a secret seed that reveals unreleased assignments.

Expected score for one-mark items is sum of probabilities. For each ability, spread = max(scores)-min(scores). Do not round before validating. Report min/max/mean/spread and pass/fail for each ability. Equal easy/medium/hard counts alone are insufficient. Do not claim difficulty calibration from synthetic values; label them as synthetic. No partial release of an invalid batch. Save generation diagnostics without exposing question content.
7. Cryptographic release and trust model
Use authenticated encryption (e.g. AES-GCM with unique nonces under each key), reviewed signature implementations and secure random keys. Bind exam ID, centre ID, version and relevant metadata to authenticated context. Use canonical serialisation for commitments. Store ciphertext, nonce/tag and algorithm version; do not store plaintext papers or raw decryption keys in ordinary application tables, logs or caches.

Design a reviewed release protocol combining centre-specific credentials, 3-of-5 trustee authorisation and an independent time-release trust boundary. Shamir secret sharing is a possible component, not a complete protocol. A quorum alone does not enforce time; a client clock or database boolean is not trusted time. Define who holds each secret, what the independent service can access, how it authenticates requests, how approval binds to the frozen commitment, and what happens if a party colludes or fails. Do not implement ad hoc cryptographic schemes or claim collusion resistance without validating the design. The generation service necessarily sees plaintext during construction unless a stronger architecture is used; explicitly declare this trusted component and residual insider risk. If a secure protocol cannot be completed, demonstrate policy enforcement separately and clearly label the missing cryptographic guarantee.

State machine: DRAFT -> GENERATED -> VALIDATED -> FROZEN -> DISTRIBUTED -> RELEASED -> CLOSED. FAILED is explicit. Release only after valid frozen commitment, sufficient distinct approvals, valid centre identity and trusted time authorisation. Use idempotent transitions and reject stale or mismatched approvals. A release operation must not expose keys for other centres. Never add a hidden admin bypass.
8. Offline centre workflow
All centres pre-download their encrypted package and necessary verification metadata before T. Cache only the application shell and encrypted content via service worker/IndexedDB; never cache plaintext or authenticated API responses indiscriminately. Offline centre must have pre-provisioned credentials and a usable local application. At T, an alternative channel delivers authenticated release material (simulated SMS only if permitted). Measure <=200 bytes in actual wire encoding including required authentication metadata. Do not assume a short PIN alone is secure. Validate authenticity, exam binding and centre binding; reject invalid or stale payloads. Decrypt locally only when the validated protocol permits. Provide clear errors for missing package, invalid credential, corrupted ciphertext and unavailable release material. Queue minimal offline audit events and sync idempotently after reconnect; offline logs have weaker trust guarantees. Test with browser network disabled, reload and no API calls. Document that complete loss of every communication channel at T is a separate limitation unless a validated alternative exists.
9. Assignment integrity
Commit to canonical exam/version/centre/question-version/position mappings before release. Use SHA-256 and digital signatures with independently retained commitments; a hash stored beside editable data is insufficient. Consider a signed Merkle root for compact verification, if useful. Protect commitments against premature disclosure of sensitive assignment details. Verify signatures against a pinned trusted public key, not an arbitrary key supplied with the record. Freeze assignments; any legitimate regeneration creates a new version and invalidates prior approvals. Demonstrate tamper detection using synthetic fixtures.
10. Audit and incident handling
Log API request metadata and all sensitive access decisions. Use correlation IDs and structured reason codes. Enforce authorisation before data access, validate input, rate-limit expensive operations, and separate audit records from mutable incident status. Use append-only permissions and independently retained signed checkpoints for tamper evidence; a hash chain alone cannot prevent truncation by a privileged writer. Avoid unnecessary IP retention; network location is approximate and not proof of identity. Unexpected network -> flag for verification; invalid permissions -> deny; premature release -> deny and alert; abnormal bulk access -> review and rate-limit where appropriate. Never automatically accuse or report an individual. Only authorised officials may escalate reviewed incidents. Use synthetic events for demonstrations and label them as such.
11. Leak investigation engine
Input: authorised investigator submits text evidence for an exam. Preserve original evidence hash and provenance. Normalise Unicode, whitespace and formatting while preserving mathematical symbols, numbers and negation. Match exact text first, then token/edit-distance similarity; optional embeddings can retrieve candidates but must not be sole evidence. Keep ambiguous matches and unmatched items. Deduplicate repeated leaked questions. Use frozen question-to-paper and question-to-setter mappings. Evaluate single-paper and bounded mixed-source hypotheses (up to three papers), setter-origin hypotheses and fabricated/unmatched content. Prefer explanations with strong coverage, fewer unsupported sources and discriminative questions; avoid treating common questions as equally informative. Candidate pruning is acceptable but disclose that it may miss combinations. Do not present heuristic scores as probabilities of guilt. Output matched/unmatched counts, candidate sources, competing hypotheses, evidence per candidate, ambiguity and limitations. Report inconclusive when evidence is insufficient. Test synthetic exact, partial, edited, decoy, mixed-source, setter-memory and fabricated cases with known ground truth; report measured accuracy and false attribution rates, not invented metrics. Keep investigator access scoped and auditable.
12. API contract proposal
All routes under /api/v1; validate with Zod; use consistent error envelope {error:{code,message,requestId}}. Never include internal stack traces or secrets in responses. Use pagination for tables. Mutations require appropriate session, object permissions and CSRF protections where applicable.
Method/path	Purpose
GET /me	Current authorised identity
GET, POST /questions	Scoped list/create
PATCH /questions/:id	Own unfrozen question update
POST /exams	Create exam
POST /exams/:id/generate	Start bounded generation job
GET /exams/:id/fairness	Aggregate validation report
POST /exams/:id/freeze	Freeze validated assignment version
POST /exams/:id/distribute	Prepare encrypted packages
GET /centres/me/package/:examId	Own encrypted package
POST /centres/me/heartbeat	Update connectivity
POST /exams/:id/approvals	Submit trustee approval
GET /exams/:id/release-status	Non-secret release metadata
POST /exams/:id/release	Request authorised release via protocol
GET /audit	Scoped audit records
GET /incidents	Scoped incident list
PATCH /incidents/:id	Human review resolution
POST /leaks	Create investigation
GET /leaks/:id	Evidence and results
POST /attempts	Optional start student attempt
PUT /attempts/:id/answers/:questionId	Optional idempotent autosave
POST /attempts/:id/submit	Optional final submission


These are suggested endpoints, not official requirements. Use 401 for missing identity, 403 for denied access, 409 for invalid state, 422 for invalid domain constraints, 429 for rate limits. Do not reveal existence of inaccessible sensitive resources unnecessarily.
13. UI and interaction
Professional security SaaS aesthetic: dark navy background #090E17, surface #111B2B, primary #3B82F6, success #22C55E, warning #F59E0B, danger #EF4444. Geist/Inter, monospace identifiers, Lucide icons, reusable sidebar and responsive tables. Use accessible contrast, keyboard navigation, labelled controls, loading/empty/error states. Do not rely on colour alone. No decorative charts with fake data presented as real.

Admin: overview, question bank metadata, generation/fairness, centre management, release control, security monitoring/audit. Setter: own question list, create/edit, submission status. Trustee: pending release, commitment details, approve/reject, history. Centre: exam list, encrypted package status, countdown, LAN release, candidate attendance and registered workstations. Investigator: evidence submission, results, competing hypotheses, history/report. Optional student: waiting room, exam interface, submission confirmation. Route guards must be backed by API authorisation. Countdown is display only, never a security control. No answer keys in printed papers or student payloads.
14. Centre workstation sessions
Use a centre LAN server for the same digital sitting in connected and disconnected centres. Pre-stage the scoped encrypted package, local application, signed verification material, registered device credentials and minimum candidate roster. Require operator-confirmed identity and attendance before check-in. The device credential is distinct from candidate sessions and centre release credentials. Enforce the exam window using the supervised centre runtime clock. Persist answers and final submissions locally and validate them centrally on reconnect. Keep legacy student and physical result records for historical compatibility.
15. Testing and acceptance
Unit: probability formula, fairness spread, exact topic/setter constraints, uniqueness, canonical serialisation, state transitions, matching normalisation, payload byte measurement. Integration: role isolation, cross-centre denial, setter isolation, distinct trustee approvals, stale approval rejection, trusted release conditions, package verification, audit persistence. E2E: generate 500 valid papers; distribute; deny early release; approve with three trustees; unlock online; unlock offline with network disabled; reject tampered package; investigate synthetic mixed leak. Use controlled local fixtures and authorised test environments only. Test failure paths, not just happy paths. Measure actual generation runtime, payload size, fairness spreads and investigation results. Document any unimplemented security property as a blocker.
16. Engineering workflow
Before editing: inspect repo, package manager, schema, existing tests and git status. Identify conflicts and dependencies. Make small coherent changes, reuse existing abstractions, avoid unrelated refactors. Do not overwrite teammate changes or reset git history. Never commit secrets or .env files. Use .env.example with placeholders. Run lint, typecheck, unit tests and build after meaningful changes; report exact failures and do not claim success without results. Use feature branches if team agrees; commit logical milestones. Ask before destructive migrations, external paid services, production deployment or changes to trust assumptions. Keep README, architecture, threat model, API and demo instructions current. Declare AI tools and external libraries used; confirm event rules with organisers.
17. Suggested build sequence
1. Scaffold, roles, schema, synthetic seed and shared dashboard shell.
2. Generation and independent fairness validator; prove full-scale constraints.
3. Freeze, encrypted packages and commitment verification.
4. Reviewed release design, trustee workflow and independent time boundary.
5. Offline package cache and authenticated release integration.
6. Audit/incident review and leak investigation.
7. Integration tests, demo data, documentation and presentation.
   Parallelise independent modules across teammates. Protect time for integration, breaks and testing. Do not sacrifice core correctness for optional screens.
18. Definition of done and demo narrative
A feature is done only when implemented, authorised, validated, tested and documented. Demonstrate: seed bank -> generate 500 distinct fair papers -> freeze commitments -> pre-distribute encrypted packages -> reject early access -> collect distinct approvals -> release at T -> offline centre unlock -> tamper rejection -> submit synthetic altered/mixed leak -> show evidence and uncertainty. Explain trusted components, residual insider risk, offline channel assumptions and incomplete guarantees. Distinguish real cryptographic enforcement from simulated policy. Never invent test results, claim production readiness or hide limitations.