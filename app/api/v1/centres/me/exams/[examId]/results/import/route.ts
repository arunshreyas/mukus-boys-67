import crypto from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function POST() {
  return apiError(
    403,
    "PRINTED_EXAMS_RETIRED",
    "Physical/printed examination CSV result uploads are retired. All centres conduct digital examinations synced via SyncBundle.",
    crypto.randomUUID()
  );
}
