# GHOST PAPER — Authentication, RBAC & User Management API

## 1. Permissions Matrix (Deny-by-Default)

| Role | Allowed Permissions | Explicitly Denied |
|---|---|---|
| `ADMIN` | `users:read`, `users:provision`, `users:manage_status`, `users:link_identity`, `questions:list_meta`, `questions:preview`, `centres:read_all`, `exams:configure` | `release:approve`, `attempts:own`, answer-key decryption |
| `SETTER` | `questions:list_meta`, `questions:manage_own` (unfrozen own), `questions:preview` (own) | Other setters' questions, user provisioning, release approvals |
| `TRUSTEE` | `release:approve` | Plaintext papers, user management |
| `CENTRE_OPERATOR` | `centres:read_own` (assigned centre only) | Other centres, user management |
| `INVESTIGATOR` | `questions:list_meta`, `investigations:manage` | Modifying frozen assignments, user management |
| `STUDENT` | `attempts:own` | Answer keys, other attempts, admin/centre routes |

## 2. Backend Endpoints

All routes live under `/api/v1`, validate inputs with Zod, enforce server-side Clerk identity + Supabase `User` resolution (`PENDING`/`SUSPENDED`/`DISABLED` and unlinked synthetic identities are rejected), and log every decision to `AuditLog`.

| Method & Path | Required Role / Permission | Description |
|---|---|---|
| `GET /api/v1/me` | Authenticated active user | Returns resolved identity, role, centreId, and permissions |
| `GET /api/v1/users` | `ADMIN` (`users:read`) | Paginated, filtered user list |
| `POST /api/v1/users` | `ADMIN` (`users:provision`) | Provision a new user (409 on duplicate email/clerkId) |
| `GET /api/v1/users/:id` | `ADMIN` (`users:read`) | Fetch single user metadata |
| `PATCH /api/v1/users/:id/status` | `ADMIN` (`users:manage_status`) | Transition status (`PENDING\|ACTIVE\|SUSPENDED\|DISABLED`) |
| `POST /api/v1/users/:id/link-identity` | `ADMIN` (`users:link_identity`) | Link a verified `clerkId` to an existing user/setter/operator |
| `GET /api/v1/centres/me` | `CENTRE_OPERATOR` (`centres:read_own`) | Fetch assigned centre metadata (no private keys) |
| `POST /api/v1/webhooks/clerk` | Svix signature (`verifyWebhook`) | Idempotent sync (`user.created` -> `PENDING STUDENT`, `user.updated`, `user.deleted`) |
