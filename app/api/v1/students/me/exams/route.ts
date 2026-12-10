import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { listStudentEnrolledExams } from "@/services/students/discovery";

export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const url = new URL(req.url);
    const rawFilter = url.searchParams.get("filter") ?? "all";
    const filter =
      rawFilter === "upcoming" || rawFilter === "history" ? rawFilter : "all";

    const enrollments = await listStudentEnrolledExams(actor.id, filter);
    return NextResponse.json({ enrollments, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
