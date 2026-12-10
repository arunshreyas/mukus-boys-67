# GHOST PAPER — Centre Connectivity Management API

## Overview
- **Heartbeat Interval (proposed default):** `30` seconds; **Offline Timeout:** `90` seconds.
- Centres with no heartbeat and no simulation report `UNKNOWN`.
- Simulated connectivity (`connectivitySource = "SIMULATION"`) never fabricates `lastHeartbeat` timestamps.
- Connectivity status is informational/operational only and never grants permission to decrypt or release examination papers.

## Endpoints

| Method & Path | Required Role | Description |
|---|---|---|
| `GET /api/v1/centres` | `ADMIN`, `INVESTIGATOR` | Paginated centres with effective connectivity status & filters |
| `GET /api/v1/centres/stats` | `ADMIN`, `TRUSTEE`, `INVESTIGATOR` | Aggregate connectivity counts (`ONLINE`, `OFFLINE`, `UNKNOWN`, by source) |
| `GET /api/v1/centres/:id` | `ADMIN`, `INVESTIGATOR`, or `CENTRE_OPERATOR` (own centre only) | Single centre connectivity details |
| `GET /api/v1/centres/me` | `CENTRE_OPERATOR` | Own assigned centre metadata & connectivity |
| `POST /api/v1/centres/heartbeat` | `CENTRE_OPERATOR` | Authenticated heartbeat for operator's own assigned `centreId` |
| `GET /api/v1/exams/:id/connectivity` | `ADMIN`, `TRUSTEE`, `INVESTIGATOR` | Latest `ExamConnectivitySnapshot` breakdown for an examination |

## CLI Commands
- `npm run centres:simulate [-- --seed <seed> --offline 100]`
- `npm run centres:validate`
- `npm run centres:stats`
