import React from "react";

export function PageHeader({
  badge,
  title,
  description,
  actions,
}: {
  badge?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-[#27272A] pb-6 md:flex-row md:items-end md:justify-between">
      <div className="flex flex-col items-start gap-2.5 max-w-2xl">
        {badge && (
          <StatusPill tone="neutral" label={badge} />
        )}
        <h1 className="text-[28px] leading-[34px] md:text-[34px] md:leading-[40px] font-semibold tracking-[-0.7px] text-[#FAFAFA]">
          {title}
        </h1>
        {description && (
          <p className="text-[14px] leading-[20px] text-[#A1A1AA] text-pretty">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatusPill({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "success" | "warning" | "danger" | "neutral";
}) {
  const dotColor =
    tone === "success"
      ? "bg-[#22C55E]"
      : tone === "warning"
      ? "bg-[#F59E0B]"
      : tone === "danger"
      ? "bg-[#EF4444]"
      : "bg-[#A1A1AA]";

  return (
    <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#18181B] text-[#A1A1AA] border border-[#27272A] font-mono text-[12px] leading-[16px]">
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function Panel({
  children,
  className = "",
  title,
  subtitle,
  rightSlot,
}: {
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <section
      className={`rounded-lg bg-[#111113] border border-[#27272A] p-5 ${className}`}
    >
      {(title || rightSlot) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            {title && (
              <h2 className="text-[15px] leading-[22px] font-semibold tracking-[-0.2px] text-[#FAFAFA]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-[13px] leading-[18px] text-[#A1A1AA]">
                {subtitle}
              </p>
            )}
          </div>
          {rightSlot}
        </header>
      )}
      {children}
    </section>
  );
}

export function MetricTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="rounded-lg bg-[#111113] border border-[#27272A] p-4 flex flex-col gap-1.5">
      <span className="font-mono text-[11px] leading-[16px] uppercase tracking-[0.04em] text-[#71717A]">
        {label}
      </span>
      <span className="text-[24px] leading-[30px] font-semibold tracking-[-0.4px] tabular-nums text-[#FAFAFA]">
        {value}
      </span>
      {hint && (
        <span className="text-[12px] leading-[16px] text-[#A1A1AA]">{hint}</span>
      )}
    </div>
  );
}

export function ActionButton({
  children,
  variant = "primary",
  pill = false,
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger";
  pill?: boolean;
}) {
  const radius = pill ? "rounded-full" : "rounded-md";
  const style =
    variant === "primary"
      ? "bg-[#FAFAFA] text-[#09090B] hover:opacity-90 transition-opacity"
      : variant === "danger"
      ? "bg-[#18181B] text-[#FCA5A5] border border-[#EF4444]/40 hover:bg-[#1F1F23] transition-colors"
      : "bg-[#18181B] text-[#FAFAFA] border border-[#27272A] hover:bg-[#1F1F23] transition-colors";

  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-[13px] leading-[18px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAFAFA] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${radius} ${style} ${className}`}
    >
      {children}
    </button>
  );
}

export function FieldLabel({
  children,
  htmlFor,
}: {
  children: React.ReactNode;
  htmlFor?: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-[12px] leading-[16px] font-medium text-[#A1A1AA] mb-1.5"
    >
      {children}
    </label>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-[13px] leading-[18px] text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none focus:ring-2 focus:ring-[#FAFAFA] ${
        props.className ?? ""
      }`}
    />
  );
}

export function TextArea(
  props: React.TextareaHTMLAttributes<HTMLTextAreaElement>
) {
  return (
    <textarea
      {...props}
      className={`w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-[13px] leading-[18px] text-[#FAFAFA] placeholder:text-[#71717A] focus:outline-none focus:ring-2 focus:ring-[#FAFAFA] ${
        props.className ?? ""
      }`}
    />
  );
}

export function SelectInput(
  props: React.SelectHTMLAttributes<HTMLSelectElement>
) {
  return (
    <select
      {...props}
      className={`w-full rounded-md border border-[#27272A] bg-[#09090B] px-3 py-2 text-[13px] leading-[18px] text-[#FAFAFA] focus:outline-none focus:ring-2 focus:ring-[#FAFAFA] ${
        props.className ?? ""
      }`}
    />
  );
}

export function FeedbackBanner({
  tone,
  message,
}: {
  tone: "success" | "error" | "info";
  message: string;
}) {
  const border =
    tone === "error"
      ? "border-[#EF4444]/40 text-[#FCA5A5]"
      : tone === "success"
      ? "border-[#22C55E]/40 text-[#86EFAC]"
      : "border-[#27272A] text-[#A1A1AA]";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-md border bg-[#111113] px-4 py-3 text-[13px] leading-[18px] ${border}`}
    >
      {message}
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-lg border border-dashed border-[#27272A] bg-[#0C0C0E] p-8 text-center">
      <div className="text-[14px] font-medium text-[#FAFAFA]">{title}</div>
      <p className="mt-1 text-[13px] text-[#A1A1AA]">{description}</p>
    </div>
  );
}

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-14 rounded-lg border border-[#27272A] bg-[#111113] animate-pulse"
        />
      ))}
    </div>
  );
}

const LIFECYCLE_STAGES = [
  "DRAFT",
  "SCHEDULED",
  "GENERATING",
  "GENERATED",
  "VALIDATING",
  "VALIDATED",
  "FROZEN",
  "ENCRYPTED",
  "DISTRIBUTED",
  "RELEASED",
  "IN_PROGRESS",
  "CLOSED",
] as const;

export function LifecycleTimeline({ status }: { status: string }) {
  const activeIdx = LIFECYCLE_STAGES.indexOf(
    status as (typeof LIFECYCLE_STAGES)[number]
  );
  const isTerminalError = status === "FAILED" || status === "CANCELLED";

  return (
    <div className="space-y-2.5">
      {isTerminalError && (
        <FeedbackBanner
          tone="error"
          message={`Examination is currently in ${status} state.`}
        />
      )}
      <div className="flex flex-wrap gap-1.5" aria-label={`Lifecycle stage: ${status}`}>
        {LIFECYCLE_STAGES.map((stage, idx) => {
          const isCurrent = stage === status;
          const isDone = activeIdx > idx;
          return (
            <div
              key={stage}
              className={`px-2.5 py-1 rounded font-mono text-[10px] border transition-colors ${
                isCurrent
                  ? "border-[#FAFAFA] bg-[#FAFAFA] text-[#09090B] font-semibold"
                  : isDone
                  ? "border-[#22C55E]/40 bg-[#18181B] text-[#86EFAC]"
                  : "border-[#27272A] bg-[#09090B] text-[#71717A]"
              }`}
            >
              {stage}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "primary",
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: "primary" | "danger";
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4 shadow-2xl">
        <h3 id="confirm-modal-title" className="text-[16px] font-semibold text-[#FAFAFA]">
          {title}
        </h3>
        <p className="text-[13px] leading-[19px] text-[#A1A1AA]">{description}</p>
        <div className="flex justify-end gap-2 pt-2">
          <ActionButton variant="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </ActionButton>
          <ActionButton variant={confirmVariant} disabled={busy} onClick={onConfirm}>
            {busy ? "Processing..." : confirmLabel}
          </ActionButton>
        </div>
      </div>
    </div>
  );
}

export function DetailDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex justify-end bg-black/70"
    >
      <div className="w-full max-w-xl bg-[#0C0C0E] border-l border-[#27272A] h-full overflow-y-auto p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-[#27272A] pb-4">
          <div className="space-y-1">
            <h3 className="text-[16px] font-semibold text-[#FAFAFA]">{title}</h3>
            {subtitle && (
              <div className="font-mono text-[11px] text-[#71717A]">{subtitle}</div>
            )}
          </div>
          <ActionButton variant="secondary" onClick={onClose}>
            Close
          </ActionButton>
        </div>
        {children}
      </div>
    </div>
  );
}
