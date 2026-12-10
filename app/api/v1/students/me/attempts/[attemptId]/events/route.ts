import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function POST() {
  return apiError(
    403,
    "REMOTE_EXAM_ATTEMPTS_RETIRED",
    "Remote examination telemetry is disabled. Candidates sit at supervised centre workstations.",
    crypto.randomUUID()
  );
}
