# Phase 2 — Examination Engine & Commitment Validation Report

**Status:** **PASSED**  
**Isolated E2E Examination ID:** `cmxhi5ee90000rkwej32wd3pd`  
**Generation Job ID:** `cmxhi5els0001rkwe9jv1nsov`  
**Generation Run ID:** `cmxhi5f240003rkwezdh6k7wn`  
**Assignment Commitment ID:** `cmxhi605s0zi0rkwe6nqwd3sv`

## 1. End-to-End Execution Metrics (`npm run phase2:e2e`)
- **Simulated Connectivity:** `400` `ONLINE`, `100` `OFFLINE` (seed: `phase2-e2e-2026`)
- **Scheduler + Generation + DB Persistence Runtime:** `16,440ms`
- **Independent Validation Runtime:** `3,598ms` (`passed = true`)
- **Total E2E Runtime:** `36,275ms`
- **Papers Generated / Unique Sets:** `500` / `500`
- **Total Persisted `PaperQuestion` Assignments:** `45,000` (`90` per paper, `9` per topic, `<= 6` per setter)

## 2. Ed25519 Signed Commitment Verification
- **Manifest Version:** `gp-commitment-v1`
- **Signing Key ID:** `DEV-ONLY-ED25519-V1` (`isDevKey = true`, development-only key derived locally; production requires `COMMITMENT_SIGNING_PRIVATE_KEY`)
- **Commitment Hash (SHA-256):** `569dbdd2decffbb56481c28aedfc9702e2721d6ce2c8dcbdbbc7bde0c031847c`
- **Verification:** `verified = true`, `hashMatches = true`, `signatureValid = true`
- **Frozen Modification Rejection:** `true` (`EXAM_IMMUTABLE`)
- **Audit Chain:** `total = 5`, `hashMismatches = 0`, `brokenLinks = 0`

> **Trust Limitation:** Signed commitments provide post-freeze tamper evidence against manifest/assignment edits, but do **not** provide confidentiality or prevent early release (Phase 3 scope).
