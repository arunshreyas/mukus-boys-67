import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function POST() {
  return apiError(
    403,
    "REMOTE_EXAM_ATTEMPTS_RETIRED",
    "Remote examination submission is disabled. Candidates submit at their assigned centre workstation.",
    crypto.randomUUID()
  );
}
