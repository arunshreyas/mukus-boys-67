import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function GET() {
  return apiError(
    403,
    "REMOTE_EXAM_ATTEMPTS_RETIRED",
    "Remote examination attempts are disabled. Candidates use their assigned centre workstation (/terminal).",
    crypto.randomUUID()
  );
}
