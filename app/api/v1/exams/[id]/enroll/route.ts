import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function POST() {
  return apiError(
    403,
    "SELF_ENROLLMENT_RETIRED",
    "Self-enrolment is disabled. Candidates are assigned seats via the central examination roster.",
    crypto.randomUUID()
  );
}
