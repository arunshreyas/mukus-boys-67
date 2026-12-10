"use client";

import React from "react";
import { QuestionRenderer } from "@/components/questions/QuestionRenderer";
import type { RenderableQuestion } from "@/services/ingestion/types";

interface PrintableQuestionProps {
  question: RenderableQuestion;
  questionNumber: number;
  offlineAssetMap?: Record<string, string>;
}

/**
 * Print-friendly examination paper layout.
 * Never renders answer correctness flags.
 */
export function PrintableQuestion({
  question,
  questionNumber,
  offlineAssetMap,
}: PrintableQuestionProps) {
  return (
    <div className="break-inside-avoid border-b border-slate-300 py-4 text-slate-900">
      <div className="mb-2 flex items-center justify-between text-xs text-slate-600">
        <span className="font-mono">
          {question.topicCode} — {question.subject}
        </span>
        <span className="font-mono">[1 Mark]</span>
      </div>
      <QuestionRenderer
        question={question}
        questionNumber={questionNumber}
        showCorrectAnswer={false}
        offlineAssetMap={offlineAssetMap}
        printable={true}
      />
    </div>
  );
}
