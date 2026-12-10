# GHOST PAPER (`secured`) — Complete Implementation Status & Roadmap

**Branch:** `feat/complete-examination-platform`
**Last Updated:** 2026-12-10

## 1. Product Objectives & Trust Architecture
Build a fully integrated, end-to-end secure examination platform (`secured` / GHOST PAPER) supporting six isolated user roles (`ADMIN`, `SETTER`, `TRUSTEE`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT`), cryptographic pre-release protection (`gp-release-v1`), 1PL IRT fairness validation across 500 centres, `<= 200`-byte offline centre unlock payloads, server-authoritative digital exam sessions, evaluation, result publication, request logging, tamper-evident audit chains, and leak attribution.

## 2. Repository Audit Matrix

| Subsystem | Status | Implemented Routes, Services & Verified State |
| :--- | :--- | :--- |
| **Landing Page (`/`)** | Implemented & Verified | Dark minimal UI (`#09090B`/`#111113`/`#27272A`/`#FAFAFA`), floating rounded navbar, `forceRedirectUrl="/portal"`, `/portal` button when signed in (`app/page.tsx`). |
| **Authentication & Role Routing (`/portal`, Clerk)** | Implemented & Verified | Hybrid registration (`STUDENT` public signup; staff invite-only). All 5 named Trustees (`Kalpana Singh`, `Mukesh Singh`, `Saurabh Singh`, `Avinash Soni`, `Raj Mohan Mishra`) active & linked. `System Administrator` (`admin@ghostpaper.local`) awaiting `npm run admin:create` linkage to owner's Clerk ID. |
| **Admin Portal (`/admin/*`)** | Implemented & Verified | Server layout guard (`ADMIN`) across `/admin`, `/admin/exams`, `/admin/exams/[id]`, `/admin/generation`, `/admin/release`, `/admin/centres`, `/admin/question-bank`, `/admin/results`, `/admin/users`, `/admin/request-logs`, `/admin/audit-logs`, `/admin/incidents`, `/admin/settings`. |
| **Trustee Portal (`/trustee/*`)** | Implemented & Verified | Server layout guard (`TRUSTEE`) across `/trustee`, `/trustee/commitments`, `/trustee/security` (`GET /api/v1/trustee/overview`, `POST /api/v1/exams/:id/approvals`, `?deepVerify=true`). |
| **Setter Portal (`/setter/*`)** | Implemented & Verified | Server layout guard (`SETTER`), question creation/filter/edit of own unfrozen items (`PATCH /api/v1/questions/[id]`), `/setter/coverage` 75-question/10-topic target matrix. |
| **Centre Operator Portal (`/centre/*`)** | Implemented & Verified | Server layout guard (`CENTRE_OPERATOR`), `/centre` online heartbeat & package receipt sync, `/centre/offline` IndexedDB + Service Worker + WebCrypto `GP1:` unlock + printable paper, `/centre/results` attendance & physical CSV import. |
| **Investigator Portal (`/investigator/*`)** | Implemented & Verified | Server layout guard (`INVESTIGATOR`), `/investigator` security incident queue, `/investigator/incidents/[id]` timeline + correlated audit/request logs + resolution notes, `/investigator/leaks` leak attribution engine (`POST /api/v1/leaks`, `GET /api/v1/leaks/[id]`), `/investigator/logs` read-only audit & HTTP request logs. |
| **Student Portal (`/student/*`)** | Implemented & Verified | Server layout guard (`STUDENT`), `/student` dashboard, `/student/exams` discovery & enrolment, `/student/exams/[id]` schedule + admit card + waiting room + instruction ack, `/student/exam` distraction-free MCQ engine with optimistic save/retry + confirm modal, `/student/results` published results & history, `/student/profile`. |
| **Testing & Verification** | Implemented & Verified | `51/51` unit & security regression tests passing (`npm test`), `npm run platform:e2e`, `npm run admin-trustee:e2e`, `npx tsc --noEmit` (0 errors), `npm run lint` (0 errors), `npm run build` (`62/62` routes). |

## 3. Known Limitations & External Blockers
- **External Blocker 1 (`QUESTION_ENCRYPTION_KEY`):** Existing 3,000 `Question` rows in Supabase were encrypted under the prior Phase 1 dev key derived from the earlier `DATABASE_URL`. Decrypting legacy `Question` rows fails closed (`409 QUESTION_KEY_MISMATCH`) unless the prior `QUESTION_ENCRYPTION_KEY` is provided or dev re-encryption is performed.
- **External Blocker 2 (`System Administrator` `clerkId`):** `admin@ghostpaper.local` remains `clerkId: null` until linked with `npm run admin:create -- --email <email> --name "<Name>" --clerk-id user_...`.
- **Single-Host TTA Assumption:** In local development without external `TTA` hosting, `services/time-authority/tta-service.ts` executes in-process under isolated logic; production requires deploying `TTA` on an independent trust boundary with `TTA_SIGNING_PRIVATE_KEY` and `TTA_SEAL_KEY`.
