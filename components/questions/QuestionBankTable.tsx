"use client";

import React from "react";
import { ChevronLeft, ChevronRight, Eye, ShieldCheck } from "lucide-react";

export interface QuestionMetadataRow {
  id: string;
  sourceId: string | null;
  subject: string;
  originalChapter: string;
  originalExam: string;
  topicCode: string;
  topicName: string;
  setterName: string;
  difficulty: number;
  difficultyProvenance: string;
  contentFormats: string[];
  validationStatus: string;
  version: number;
}

interface QuestionBankTableProps {
  rows: QuestionMetadataRow[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPreview?: (questionId: string) => void;
  canPreview?: boolean;
}

export function QuestionBankTable({
  rows,
  total,
  page,
  pageSize,
  onPageChange,
  onPreview,
  canPreview = false,
}: QuestionBankTableProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="rounded-xl border border-slate-800 bg-[#111B2B] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-300">
          <thead className="border-b border-slate-800 bg-[#0D1524] text-xs uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Source ID</th>
              <th className="px-4 py-3">Topic</th>
              <th className="px-4 py-3">Chapter</th>
              <th className="px-4 py-3">Setter</th>
              <th className="px-4 py-3">Difficulty (b)</th>
              <th className="px-4 py-3">Formats</th>
              <th className="px-4 py-3">Status</th>
              {canPreview && <th className="px-4 py-3 text-right">Preview</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={canPreview ? 8 : 7}
                  className="px-4 py-8 text-center text-slate-400"
                >
                  No questions match the current filters.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-mono text-xs text-slate-300">
                    {row.sourceId ?? row.id.slice(0, 10)}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded bg-blue-500/15 px-2 py-0.5 font-mono text-xs text-blue-300 border border-blue-500/30">
                      {row.topicCode}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-200">
                    {row.originalChapter}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-400">
                    {row.setterName}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {row.difficulty.toFixed(3)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {row.contentFormats.map((fmt) => (
                        <span
                          key={fmt}
                          className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                        >
                          {fmt}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300 border border-emerald-500/30">
                      <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                      {row.validationStatus}
                    </span>
                  </td>
                  {canPreview && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onPreview?.(row.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-200 hover:border-blue-500 hover:text-blue-300"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Preview
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between border-t border-slate-800 bg-[#0D1524] px-4 py-3 text-xs text-slate-400">
        <span>
          Showing page <strong className="text-slate-200">{page}</strong> of{" "}
          <strong className="text-slate-200">{totalPages}</strong> ({total}{" "}
          questions)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-slate-200 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Prev
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-slate-200 disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
