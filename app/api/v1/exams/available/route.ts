import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { listAvailableExamsForStudent } from "@/services/students/discovery";

export async function GET(req: Request) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireRole("STUDENT");
    const url = new URL(req.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("pageSize") ?? "20");
    const openOnly = url.searchParams.get("openOnly") === "true";

    const data = await listAvailableExamsForStudent({
      studentUserId: actor.id,
      page,
      pageSize,
      acceptingRegistrationOnly: openOnly,
    });
    return NextResponse.json({ ...data, requestId });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
