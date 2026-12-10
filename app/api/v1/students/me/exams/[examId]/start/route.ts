import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function POST() {
  return apiError(
    403,
    "REMOTE_EXAM_ATTEMPTS_RETIRED",
    "Remote examination attempts are disabled. Candidates must sit at their assigned centre workstation (/terminal).",
    crypto.randomUUID()
  );
}
