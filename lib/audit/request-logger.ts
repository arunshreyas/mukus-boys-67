import { prisma } from "@/lib/db/prisma";

export interface ApiRequestLogInput {
  requestId: string;
  method: string;
  endpoint: string;
  statusCode: number;
  durationMs: number;
  actorId?: string | null;
  actorRole?: string | null;
  outcome: "ALLOWED" | "DENIED" | "ERROR";
  reasonCode?: string | null;
  examId?: string | null;
  centreId?: string | null;
}

/**
 * Persists HTTP API traffic metadata to ApiRequestLog.
 * Distinct from domain-level AuditLog. Never stores tokens, bodies, keys, or secrets.
 */
export async function recordApiRequestLog(input: ApiRequestLogInput): Promise<void> {
  try {
    await prisma.apiRequestLog.create({
      data: {
        requestId: input.requestId,
        method: input.method.toUpperCase(),
        endpoint: input.endpoint,
        statusCode: input.statusCode,
        durationMs: Math.max(0, Math.round(input.durationMs)),
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        outcome: input.outcome,
        reasonCode: input.reasonCode ?? null,
        examId: input.examId ?? null,
        centreId: input.centreId ?? null,
      },
    });
  } catch (err) {
    console.error("[ApiRequestLog] Failed to record request metadata:", err);
  }
}

export function startRequestTelemetry(req: Request, requestId: string) {
  const startedAt = Date.now();
  const url = new URL(req.url);
  const endpoint = url.pathname;
  const method = req.method;

  return {
    requestId,
    method,
    endpoint,
    async log(params: {
      statusCode: number;
      actorId?: string | null;
      actorRole?: string | null;
      outcome: "ALLOWED" | "DENIED" | "ERROR";
      reasonCode?: string | null;
      examId?: string | null;
      centreId?: string | null;
    }) {
      await recordApiRequestLog({
        requestId,
        method,
        endpoint,
        statusCode: params.statusCode,
        durationMs: Date.now() - startedAt,
        actorId: params.actorId ?? null,
        actorRole: params.actorRole ?? null,
        outcome: params.outcome,
        reasonCode: params.reasonCode ?? null,
        examId: params.examId ?? null,
        centreId: params.centreId ?? null,
      });
    },
  };
}
