import { createHash } from "node:crypto";
import { AuthError, requireRole } from "@/lib/auth/auth-service";
import { prisma } from "@/lib/db/prisma";

export const RUNTIME_AUTH_HEADER = "x-centre-runtime-token";

/**
 * Dedicated runtime credentials work without a human Clerk session.
 * The deployment maps a 256-bit random credential's SHA-256 digest to its
 * assigned operator and centre IDs. Only centre runtime routes accept it.
 */
export async function requireCentreRuntimeOperator(req: Request) {
  const token = req.headers.get(RUNTIME_AUTH_HEADER);
  if (token === null) return requireRole("CENTRE_OPERATOR");
  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new AuthError(401, "INVALID_RUNTIME_CREDENTIAL", "Invalid centre runtime credential");
  }

  const credentials: Record<string, { operatorId: string; centreId: string }> = JSON.parse(process.env.CENTRE_RUNTIME_CREDENTIALS_JSON ?? "{}");
  const digest = createHash("sha256").update(token).digest("hex");
  const assignment = credentials[digest];
  const actor = assignment?.operatorId && assignment.centreId ? await prisma.user.findFirst({
    where: {
      id: assignment.operatorId,
      centreId: assignment.centreId,
      role: "CENTRE_OPERATOR",
      status: "ACTIVE",
      centre: { status: "ACTIVE" },
    },
    select: { id: true, role: true, centreId: true },
  }) : null;
  if (!actor?.centreId) {
    throw new AuthError(401, "INVALID_RUNTIME_CREDENTIAL", "Invalid centre runtime credential");
  }
  return actor;
}
