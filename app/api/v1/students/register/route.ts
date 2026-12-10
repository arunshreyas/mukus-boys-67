import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

/**
 * Public candidate registration via Clerk is retired under Centre-Based Digital Examination Architecture.
 * Trustees import rosters centrally (`POST /api/v1/exams/:id/candidates`) and candidates verify at `/terminal`.
 */
export async function POST() {
  return apiError(
    403,
    "PUBLIC_REGISTRATION_RETIRED",
    "Public student registration is disabled. Candidate rosters are managed centrally by trustees.",
    crypto.randomUUID()
  );
}
