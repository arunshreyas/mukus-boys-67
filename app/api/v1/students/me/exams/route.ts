import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function GET() {
  return apiError(
    403,
    "PUBLIC_STUDENT_PORTAL_RETIRED",
    "Student dashboard exam lists are retired. Candidates check in at their assigned centre workstation.",
    crypto.randomUUID()
  );
}
