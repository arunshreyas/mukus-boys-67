import { randomUUID } from "node:crypto";
import { apiError } from "@/lib/validation/api";

export async function POST() {
  return apiError(410, "USE_CENTRE_TERMINAL", "Check in on the local terminal at your assigned examination centre", randomUUID());
}
