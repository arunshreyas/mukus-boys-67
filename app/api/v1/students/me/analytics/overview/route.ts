import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function GET() {
  return apiError(
    403,
    "PUBLIC_STUDENT_PORTAL_RETIRED",
    "Student analytics dashboards are retired. Retrieve published results at /terminal/results.",
    crypto.randomUUID()
  );
}
