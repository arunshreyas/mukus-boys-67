import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import {
  IncidentError,
  reviewSecurityIncident,
} from "@/services/incidents/incident-service";

const ReviewSchema = z.object({
  status: z.enum(["INVESTIGATING", "RESOLVED", "DISMISSED"]),
  resolution: z.string().min(3).max(2000),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "ADMIN" && actor.role !== "INVESTIGATOR") {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "ADMIN or INVESTIGATOR required", requestId } },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const parsed = ReviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: parsed.error.message, requestId } },
        { status: 422 }
      );
    }

    const updated = await reviewSecurityIncident({
      incidentId: id,
      status: parsed.data.status,
      reviewedBy: actor.id,
      resolution: parsed.data.resolution,
      requestId,
    });
    return NextResponse.json({ incident: updated, requestId });
  } catch (error) {
    if (error instanceof AuthError || error instanceof IncidentError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to update incident", requestId } },
      { status: 500 }
    );
  }
}
