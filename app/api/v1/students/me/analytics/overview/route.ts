import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import {
  getStudentAnalyticsOverview,
  getStudentTopicAnalytics,
} from "@/services/students/analytics";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const [overview, topicAnalytics] = await Promise.all([
      getStudentAnalyticsOverview(actor.id),
      getStudentTopicAnalytics(actor.id),
    ]);
    return NextResponse.json({ overview, topicAnalytics, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
