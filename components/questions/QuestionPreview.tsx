"use client";

import React from "react";
import { Eye, Lock, X } from "lucide-react";
import { QuestionCard } from "@/components/questions/QuestionCard";
import type { RenderableQuestion } from "@/services/ingestion/types";

interface QuestionPreviewProps {
  question: RenderableQuestion | null;
  loading?: boolean;
  error?: string | null;
  canViewAnswerKey?: boolean;
  onClose?: () => void;
}

export function QuestionPreview({
  question,
  loading = false,
  error = null,
  canViewAnswerKey = false,
  onClose,
}: QuestionPreviewProps) {
  return (
    <section
      aria-label="Authorised question preview"
      className="rounded-xl border border-slate-700/80 bg-[#0D1524] p-5"
    >
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Eye className="h-4 w-4 text-blue-400" aria-hidden="true" />
          <span>Authorised Question Preview</span>
          {!canViewAnswerKey && (
            <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-xs font-normal text-slate-300">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Answer key isolated
            </span>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close preview"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {loading && (
        <div className="py-8 text-center text-sm text-slate-400">
          Decrypting authorised preview...
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {!loading && !error && question && (
        <QuestionCard
          question={question}
          showCorrectAnswer={canViewAnswerKey}
        />
      )}
    </section>
  );
}
