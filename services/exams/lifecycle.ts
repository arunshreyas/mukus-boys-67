import type { ExamStatus } from "@/app/generated/prisma/client";

export class LifecycleError extends Error {
  readonly status: 409 | 422;
  readonly code: string;

  constructor(status: 409 | 422, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const ALLOWED_TRANSITIONS: Readonly<Record<ExamStatus, readonly ExamStatus[]>> = {
  DRAFT: ["GENERATING", "CANCELLED"],
  GENERATING: ["GENERATED", "DRAFT", "CANCELLED"],
  GENERATED: ["GENERATING", "VALIDATED", "CANCELLED"],
  VALIDATED: ["GENERATING", "FROZEN", "CANCELLED"],
  FROZEN: ["CLOSED", "CANCELLED"],
  DISTRIBUTED: ["RELEASED", "CLOSED"],
  RELEASED: ["CLOSED"],
  CLOSED: [],
  CANCELLED: [],
};

export function assertValidExamTransition(from: ExamStatus, to: ExamStatus): void {
  if (to === "DISTRIBUTED" || to === "RELEASED") {
    throw new LifecycleError(
      409,
      "SECURITY_SUBSYSTEM_UNAVAILABLE",
      `Transition to ${to} is disabled until cryptographic distribution and trustee release are implemented`
    );
  }
  const allowed = ALLOWED_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new LifecycleError(
      409,
      "INVALID_EXAM_TRANSITION",
      `Cannot transition exam from ${from} to ${to}`
    );
  }
}

export function assertExamMutable(status: ExamStatus): void {
  if (
    status === "FROZEN" ||
    status === "DISTRIBUTED" ||
    status === "RELEASED" ||
    status === "CLOSED" ||
    status === "CANCELLED"
  ) {
    throw new LifecycleError(
      409,
      "EXAM_IMMUTABLE",
      `Exam in status ${status} cannot be modified or regenerated`
    );
  }
}
