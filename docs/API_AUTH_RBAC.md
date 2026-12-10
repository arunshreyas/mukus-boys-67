# GHOST PAPER — Authentication, RBAC & User Management API

> **Five-Trustee Governance Architecture:** Operational administration is consolidated into the five fixed `TRUSTEE` identities (`Kalpana Singh`, `Mukesh Singh`, `Saurabh Singh`, `Avinash Soni`, `Raj Mohan Mishra`). Legacy `ADMIN` is retired with zero active permissions (`ROLE_PERMISSIONS.ADMIN = []`, returning `403 LEGACY_ADMIN_RETIRED`). See [docs/TRUSTEE_GOVERNANCE_ARCHITECTURE.md](./TRUSTEE_GOVERNANCE_ARCHITECTURE.md).

## 1. Permissions Matrix (Deny-by-Default)

| Role | Allowed Permissions | Explicitly Denied |
|---|---|---|
| `TRUSTEE` | `exams:configure`, `exams:freeze`, `exams:encrypt`, `exams:distribute`, `papers:generate`, `centres:read_all`, `centres:simulate`, `questions:list_meta`, `users:read`, `users:provision`, `users:manage_status`, `users:link_identity`, `audit:read`, `incidents:read`, `results:publish`, `release:approve` | Unilateral release (requires 3-of-5 quorum + TTA), creating/modifying/suspending/re-linking `TRUSTEE` or `ADMIN` accounts, modifying frozen assignments, resolving `SecurityIncident` (`INVESTIGATOR` only), raw question/answer-key access |
| `SETTER` | `questions:list_meta`, `questions:manage_own` (unfrozen own), `questions:preview` (own) | Other setters' questions, user provisioning, release approvals |
| `CENTRE_OPERATOR` | `centres:read_own` (assigned centre only) | Other centres, user management |
| `INVESTIGATOR` | `questions:list_meta`, `investigations:manage`, `audit:read`, `incidents:read`, `incidents:resolve` | Modifying frozen assignments, user management, release approvals |
| `STUDENT` | `attempts:own` | Answer keys, other attempts, governance/centre routes |
| `ADMIN` *(Retired)* | *(None — zero permissions)* | All operational and release routes (`403 LEGACY_ADMIN_RETIRED`) |

## 2. Backend Endpoints

All routes live under `/api/v1`, validate inputs with Zod, enforce server-side Clerk identity + Supabase `User` resolution (`PENDING`/`SUSPENDED`/`DISABLED`, retired `ADMIN`, and unlinked synthetic identities are rejected), and log every decision to `AuditLog`.

| Method & Path | Required Role / Permission | Description |
|---|---|---|
| `GET /api/v1/me` | Authenticated active user | Returns resolved identity, role, centreId, and permissions |
| `GET /api/v1/users` | `TRUSTEE` (`users:read`) | Paginated, filtered user list |
| `POST /api/v1/users` | `TRUSTEE` (`users:provision`) | Provision non-trustee user (`SETTER`, `CENTRE_OPERATOR`, `INVESTIGATOR`, `STUDENT`; rejects `TRUSTEE`/`ADMIN` with `403 TRUSTEE_GOVERNANCE_PROTECTED`) |
| `GET /api/v1/users/:id` | `TRUSTEE` (`users:read`) | Fetch single user metadata |
| `PATCH /api/v1/users/:id/status` | `TRUSTEE` (`users:manage_status`) | Transition non-trustee status (`PENDING\|ACTIVE\|SUSPENDED\|DISABLED`; rejects `TRUSTEE`/`ADMIN` with `403 TRUSTEE_GOVERNANCE_PROTECTED`) |
| `POST /api/v1/users/:id/link-identity` | `TRUSTEE` (`users:link_identity`) | Link a verified `clerkId` to a non-trustee user (rejects `TRUSTEE`/`ADMIN` with `403 TRUSTEE_GOVERNANCE_PROTECTED`) |
| `GET /api/v1/centres/me` | `CENTRE_OPERATOR` (`centres:read_own`) | Fetch assigned centre metadata (no private keys) |
| `POST /api/v1/users/:id/invite` | `TRUSTEE` (`users:link_identity`) | Issue a one-time hashed `PrivilegedInvitation` for `SETTER`, `CENTRE_OPERATOR`, or `INVESTIGATOR` |
| `POST /api/v1/invitations/accept` | Authenticated Clerk user | Verify token, email ownership & intended role; link Clerk ID & activate |
| `POST /api/v1/students/register` | Authenticated Clerk user (`STUDENT`) | Complete `StudentProfile` and activate `PENDING -> ACTIVE` student |
| `GET /api/v1/students/me` | `STUDENT` | Fetch own `StudentProfile`, enrolled exams & published results only |
| `GET /api/v1/auth/redirect` | Authenticated active user | Server-side landing path (`/trustee`, `/setter`, `/centre`, `/investigator`, `/student`; retired `ADMIN` falls back to `/portal`) |
| `POST /api/v1/webhooks/clerk` | Svix signature (`verifyWebhook`) | Idempotent sync (`user.created` -> `PENDING STUDENT`, blocks privileged email collisions) |
