"use client";

import React from "react";
import { ContentRenderer } from "@/components/questions/ContentRenderer";
import { OptionRenderer } from "@/components/questions/OptionRenderer";
import type { RenderableQuestion } from "@/services/ingestion/types";

interface QuestionRendererProps {
  question: RenderableQuestion;
  questionNumber?: number;
  showCorrectAnswer?: boolean;
  selectedOptionId?: string;
  onSelectOption?: (optionId: string) => void;
  offlineAssetMap?: Record<string, string>;
  printable?: boolean;
}

export function QuestionRenderer({
  question,
  questionNumber,
  showCorrectAnswer = false,
  selectedOptionId,
  onSelectOption,
  offlineAssetMap,
  printable = false,
}: QuestionRendererProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2.5">
        {questionNumber !== undefined && (
          <span
            className={`mt-0.5 shrink-0 font-mono text-sm font-semibold ${
              printable ? "text-slate-900" : "text-blue-400"
            }`}
          >
            Q{questionNumber}.
          </span>
        )}
        <div className="min-w-0 flex-1 text-sm leading-relaxed">
          <ContentRenderer
            blocks={question.blocks}
            offlineAssetMap={offlineAssetMap}
          />
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {question.options.map((opt) => (
          <OptionRenderer
            key={opt.id}
            option={opt}
            isAuthorizedCorrect={
              !printable &&
              showCorrectAnswer &&
              question.correctOptionId === opt.id
            }
            selected={selectedOptionId === opt.id}
            onSelect={onSelectOption}
            offlineAssetMap={offlineAssetMap}
            printable={printable}
          />
        ))}
      </div>
    </div>
  );
}
