"use client";

import React from "react";
import { QuestionRenderer } from "@/components/questions/QuestionRenderer";
import type { RenderableQuestion } from "@/services/ingestion/types";

interface QuestionCardProps {
  question: RenderableQuestion;
  questionNumber?: number;
  showCorrectAnswer?: boolean;
  selectedOptionId?: string;
  onSelectOption?: (optionId: string) => void;
  offlineAssetMap?: Record<string, string>;
}

export function QuestionCard({
  question,
  questionNumber,
  showCorrectAnswer = false,
  selectedOptionId,
  onSelectOption,
  offlineAssetMap,
}: QuestionCardProps) {
  return (
    <article className="rounded-xl border border-slate-800 bg-[#111B2B] p-5 text-slate-100 shadow-sm">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-blue-500/15 px-2 py-0.5 font-mono text-blue-300 border border-blue-500/30">
            {question.topicCode}
          </span>
          <span className="font-medium text-slate-300">{question.topicName}</span>
          <span className="text-slate-600">•</span>
          <span>{question.originalChapter}</span>
        </div>
        <div className="flex items-center gap-2 font-mono">
          <span>b = {question.difficulty.toFixed(2)}</span>
          <span className="text-slate-600">•</span>
          <span>{question.originalExam}</span>
        </div>
      </header>

      <QuestionRenderer
        question={question}
        questionNumber={questionNumber}
        showCorrectAnswer={showCorrectAnswer}
        selectedOptionId={selectedOptionId}
        onSelectOption={onSelectOption}
        offlineAssetMap={offlineAssetMap}
      />
    </article>
  );
}
