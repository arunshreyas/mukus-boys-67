import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function GET() {
  return apiError(
    403,
    "PUBLIC_STUDENT_PORTAL_RETIRED",
    "Student Clerk result endpoints are retired. Use POST /api/v1/results/lookup with your Examination ID, Roll Number, and Roster Verification Code.",
    crypto.randomUUID()
  );
}
