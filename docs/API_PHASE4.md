# Phase 4 API Reference — Student Examination Management & Digital Engine

All routes live under `/api/v1`, validate inputs with Zod, enforce Clerk + RBAC (`requireRole`), log to the hash-chained `AuditLog`, and return `{ error: { code, message, requestId } }` on failure.

## Student Profile, Discovery & Enrolment (`STUDENT`)
- `GET /api/v1/students/me` / `PATCH /api/v1/students/me` — read or update student profile (`fullName`, `institution`, `academicGrade`).
- `POST /api/v1/students/register` — public student registration completion.
- `GET /api/v1/exams/available` — paginated public/student-safe exam discovery (`?openOnly=true`).
- `GET /api/v1/exams/:id/student-details` — exam metadata, registration status, instructions, enrolment, and published result (never unreleased questions or keys).
- `GET /api/v1/students/me/exams` — student's enrolled exams (`?filter=all|upcoming|history`).
- `POST /api/v1/exams/:id/enroll` — register for an exam with optional `preferredCentreId` and `deliveryMode` (`DIGITAL` | `PHYSICAL`).
- `POST /api/v1/students/me/enrollments/:enrollmentId/cancel` — cancel before freeze/attempt start.
- `GET /api/v1/students/me/exams/:examId/admission` — non-secret `admissionRef` admit card.

## Digital Examination Engine (`STUDENT`)
- `GET /api/v1/students/me/exams/:examId/waiting-room` — fail-closed readiness check (`RELEASED`/`IN_PROGRESS`, `TrustedTimeAuthorization`, exam window, paper assigned).
- `POST /api/v1/students/me/exams/:examId/start` — idempotent attempt start/resume with authoritative `deadline = min(startedAt + durationMinutes, exam.endTime)`.
- `GET /api/v1/students/me/attempts/:attemptId/questions` — `Cache-Control: no-store, private`; delivers assigned 90 questions without `correctOptionId` or `encryptedAnswerKey`.
- `PUT /api/v1/students/me/attempts/:attemptId/answers/:questionId` — idempotent/optimistic-revision answer save, clear (`""`), and `markedForReview`.
- `POST /api/v1/students/me/attempts/:attemptId/events` — rate-limited (30/min) untrusted client visibility/fullscreen/connection events.
- `POST /api/v1/students/me/attempts/:attemptId/submit` — idempotent manual submission triggering server-side evaluation.

## Results & Analytics (`STUDENT`)
- `GET /api/v1/students/me/results` — published results only.
- `GET /api/v1/students/me/results/:resultId` — published result detail with `TopicPerformance` where available.
- `GET /api/v1/students/me/analytics/overview` — normalized percentage overview and topic analytics (`available: false` for total-only physical results).

## Centre Operator & Admin Phase 4 APIs
- `GET /api/v1/centres/me/exams/:examId/students` (`CENTRE_OPERATOR`) — own centre's allocated students and real `CentrePhysicalCounts`.
- `GET/POST /api/v1/centres/me/exams/:examId/attendance` (`CENTRE_OPERATOR`) — record `PRESENT`/`ABSENT`.
- `POST /api/v1/centres/me/exams/:examId/results` (`CENTRE_OPERATOR`) — individual physical score entry (`PENDING_REVIEW`).
- `POST /api/v1/centres/me/exams/:examId/results/import` (`CENTRE_OPERATOR`) — CSV batch upload (`dryRun` supported).
- `GET/POST /api/v1/exams/:id/enrollments` (`ADMIN`) — enrolment stats/list and sync generated centre papers to allocations.
- `POST /api/v1/exams/:id/attempts/expire` (`ADMIN` or `CRON_SECRET`) — durable auto-submission of overdue `IN_PROGRESS` attempts.
- `POST /api/v1/exams/:id/results/publish` (`ADMIN`) — publish evaluated/reviewed exam results.
