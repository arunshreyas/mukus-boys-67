import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function GET() {
  return apiError(
    403,
    "PUBLIC_EXAM_BROWSING_RETIRED",
    "Public examination self-browsing is retired. Assigned candidates authenticate at their centre workstation (/terminal).",
    crypto.randomUUID()
  );
}
