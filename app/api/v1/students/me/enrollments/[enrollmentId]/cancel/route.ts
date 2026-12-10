import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function POST() {
  return apiError(
    403,
    "SELF_ENROLLMENT_RETIRED",
    "Student self-enrolment is disabled. Candidate rosters are managed centrally by trustees.",
    crypto.randomUUID()
  );
}
