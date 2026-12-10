import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function PUT() {
  return apiError(
    403,
    "REMOTE_EXAM_ATTEMPTS_RETIRED",
    "Remote answer submission is disabled. Answers are persisted locally at the centre workstation.",
    crypto.randomUUID()
  );
}
