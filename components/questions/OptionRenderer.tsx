"use client";

import React from "react";
import { CheckCircle2 } from "lucide-react";
import { ContentRenderer } from "@/components/questions/ContentRenderer";
import type { PublicOption } from "@/services/ingestion/types";

interface OptionRendererProps {
  option: PublicOption;
  /** Must only be passed when the authenticated role is explicitly authorised to view answer keys */
  isAuthorizedCorrect?: boolean;
  selected?: boolean;
  onSelect?: (optionId: string) => void;
  offlineAssetMap?: Record<string, string>;
  printable?: boolean;
}

export function OptionRenderer({
  option,
  isAuthorizedCorrect = false,
  selected = false,
  onSelect,
  offlineAssetMap,
  printable = false,
}: OptionRendererProps) {
  const baseClass = printable
    ? "flex items-start gap-2.5 rounded border border-slate-300 px-3 py-2 text-slate-900"
    : `flex items-start gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors ${
        isAuthorizedCorrect
          ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-100"
          : selected
            ? "border-blue-500 bg-blue-500/15 text-slate-100"
            : "border-slate-700/70 bg-[#0D1524] text-slate-200 hover:border-slate-600"
      }`;

  const content = (
    <>
      <span
        className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-semibold ${
          printable
            ? "border border-slate-400 text-slate-800"
            : isAuthorizedCorrect
              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
              : selected
                ? "bg-blue-500 text-white"
                : "bg-slate-800 text-slate-300 border border-slate-700"
        }`}
      >
        {option.id}
      </span>
      <div className="min-w-0 flex-1">
        <ContentRenderer blocks={option.blocks} offlineAssetMap={offlineAssetMap} />
      </div>
      {!printable && isAuthorizedCorrect && (
        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-xs font-medium text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          Correct
        </span>
      )}
    </>
  );

  if (onSelect && !printable) {
    return (
      <button
        type="button"
        onClick={() => onSelect(option.id)}
        className={`${baseClass} w-full text-left`}
        aria-pressed={selected}
      >
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}
