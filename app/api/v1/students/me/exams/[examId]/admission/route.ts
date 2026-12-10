import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function GET() {
  return apiError(
    403,
    "PUBLIC_STUDENT_PORTAL_RETIRED",
    "Self-service admission cards are retired. Candidates verify identity at their assigned centre workstation.",
    crypto.randomUUID()
  );
}
