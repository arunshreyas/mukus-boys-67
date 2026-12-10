import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function GET() {
  return apiError(
    403,
    "PUBLIC_STUDENT_PORTAL_RETIRED",
    "Public student portals are retired. Candidates authenticate at their assigned centre workstation (/terminal).",
    crypto.randomUUID()
  );
}
