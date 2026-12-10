# GHOST PAPER — Examination Lifecycle, Paper Generation & Fairness API

All routes live under `/api/v1/exams`, enforce Clerk + Supabase RBAC, validate payloads with Zod, and record decisions to `AuditLog`.

## Endpoints

| Method & Path | Required Role / Permission | Description |
|---|---|---|
| `GET /api/v1/exams` | `ADMIN`, `TRUSTEE`, `CENTRE_OPERATOR`, `INVESTIGATOR` | List examinations (operational metadata) |
| `POST /api/v1/exams` | `ADMIN` (`exams:configure`) | Create a `DRAFT` exam (`releaseTime <= startTime < endTime`) |
| `GET /api/v1/exams/:id` | `ADMIN`, `TRUSTEE`, `CENTRE_OPERATOR`, `INVESTIGATOR` | Exam metadata & counts |
| `PATCH /api/v1/exams/:id` | `ADMIN` (`exams:configure`) | Update mutable exam metadata or cancel (`FROZEN` rejected with `409`) |
| `POST /api/v1/exams/:id/schedule` | `ADMIN` (`exams:configure`) | Schedule durable `GenerationJob` (`DRAFT -> SCHEDULED`) |
| `POST /api/v1/exams/:id/generate` | `ADMIN` (`exams:configure`) | Concurrency-locked 500-paper generation, fairness optimisation & independent validation |
| `GET /api/v1/exams/:id/generation` | `ADMIN` (`exams:configure`) | Active `GenerationRun` and `GenerationJob`s |
| `GET /api/v1/exams/:id/generation-runs` | `ADMIN` (`exams:configure`) | Generation run history |
| `GET /api/v1/exams/:id/generation-status` | `ADMIN` (`exams:configure`) | Poll `GenerationRun` history and status |
| `POST /api/v1/exams/:id/validate` | `ADMIN` (`exams:configure`) | Re-run independent batch validation against persisted DB rows |
| `GET /api/v1/exams/:id/validation` | `ADMIN`, `TRUSTEE`, `INVESTIGATOR` | Independent batch validation summary |
| `GET /api/v1/exams/:id/fairness` | `ADMIN`, `TRUSTEE`, `INVESTIGATOR` | Inspect persisted `FairnessReport` spreads (`theta = -1, 0, +1`) |
| `GET /api/v1/exams/:id/papers` | `ADMIN` (all) or `CENTRE_OPERATOR` (own `centreId` only) | Paginated paper metadata (no plaintext questions or answer keys) |
| `GET /api/v1/exams/:id/papers/:paperId` | `ADMIN` or `CENTRE_OPERATOR` (own `centreId` only; cross-centre `403`) | Single paper metadata |
| `GET /api/v1/exams/:id/centres` | `ADMIN` (`exams:configure`) | Paginated assigned centres for examination |
| `GET /api/v1/exams/:id/connectivity` | `ADMIN`, `TRUSTEE`, `INVESTIGATOR` | Latest `ExamConnectivitySnapshot` for examination |
| `POST /api/v1/exams/:id/freeze` | `ADMIN` (`exams:configure`) | Transition `VALIDATED -> FROZEN` and create Ed25519 signed `AssignmentCommitment` |
| `GET /api/v1/exams/:id/commitment` | `ADMIN`, `TRUSTEE`, `INVESTIGATOR` | Inspect signed commitment hash, signature, keyId, and public key fingerprint |
| `POST /api/v1/exams/:id/commitment/verify` | `ADMIN`, `TRUSTEE`, `INVESTIGATOR` | Recompute canonical manifest from DB and verify Ed25519 signature |
| `POST /api/v1/exams/:id/cancel` | `ADMIN` (`exams:configure`) | Cancel unfrozen/frozen exam with audit logging |
| `POST /api/v1/scheduler/run` | `CRON_SECRET` Bearer OR `ADMIN` | Execute due scheduled `GenerationJob`s |

## Fairness Disclaimer
Expected scores are computed using `P(correct | theta, b) = 1 / (1 + exp(-(theta - b)))` at `theta in {-1, 0, +1}` with `spread <= 0.5`. Synthetic difficulty parameters demonstrate the mathematical fairness model and do not establish empirical academic calibration.
