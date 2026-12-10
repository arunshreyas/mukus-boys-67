"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ActionButton,
  DetailDrawer,
  EmptyState,
  FeedbackBanner,
  FieldLabel,
  MetricTile,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/ui/Primitives";
import { QuestionPreview } from "@/components/questions/QuestionPreview";
import type { RenderableQuestion } from "@/services/ingestion/types";

interface QuestionRow {
  id: string;
  subject: string;
  topicCode: string;
  topicName: string;
  originalChapter: string;
  difficulty: number;
  validationStatus: string;
  version: number;
}

const TOPICS = [
  "BIO-01",
  "BIO-02",
  "BIO-03",
  "BIO-04",
  "BIO-05",
  "BIO-06",
  "BIO-07",
  "BIO-08",
  "BIO-09",
  "BIO-10",
];

function extractPlainBlockText(blocks?: RenderableQuestion["blocks"]) {
  if (!blocks || blocks.length === 0) return "";
  return blocks
    .map((b) => ("text" in b && typeof b.text === "string" ? b.text : ""))
    .join(" ")
    .trim();
}

export default function SetterPortalPage() {
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filterTopic, setFilterTopic] = useState("");
  const [search, setSearch] = useState("");

  const [preview, setPreview] = useState<
    (RenderableQuestion & { correctOptionId?: string }) | null
  >(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  const [topicCode, setTopicCode] = useState("BIO-01");
  const [chapter, setChapter] = useState("Cell Biology");
  const [promptText, setPromptText] = useState("");
  const [optA, setOptA] = useState("");
  const [optB, setOptB] = useState("");
  const [optC, setOptC] = useState("");
  const [optD, setOptD] = useState("");
  const [correctIdx, setCorrectIdx] = useState(0);
  const [difficulty, setDifficulty] = useState("0");
  const [busy, setBusy] = useState(false);

  const loadQuestions = useCallback(async () => {
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: "20",
      ...(filterTopic ? { topicCode: filterTopic } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
    });
    const res = await fetch(`/api/v1/questions?${qs.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setQuestions(data.items ?? []);
      setTotal(data.total ?? 0);
    }
  }, [page, filterTopic, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadQuestions();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadQuestions]);

  function resetForm() {
    setEditingId(null);
    setTopicCode("BIO-01");
    setChapter("Cell Biology");
    setPromptText("");
    setOptA("");
    setOptB("");
    setOptC("");
    setOptD("");
    setCorrectIdx(0);
    setDifficulty("0");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const url = editingId
        ? `/api/v1/questions/${editingId}`
        : "/api/v1/questions";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topicCode,
          subject: "Biology",
          originalChapter: chapter,
          promptText,
          options: [optA, optB, optC, optD],
          correctOptionIndex: correctIdx,
          difficulty: Number(difficulty),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setFeedback({
          tone: "error",
          message: data?.error?.message ?? "Operation failed",
        });
        return;
      }
      setFeedback({
        tone: "success",
        message: editingId
          ? `Updated question ${data.question.id} to v${data.question.version}.`
          : `Encrypted question ${data.question.id} created.`,
      });
      resetForm();
      await loadQuestions();
    } finally {
      setBusy(false);
    }
  }

  async function handlePreview(questionId: string, loadForEdit = false) {
    setFeedback(null);
    const res = await fetch(`/api/v1/questions/${questionId}/preview`);
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setFeedback({
        tone: "error",
        message: data?.error?.message ?? "Preview denied",
      });
      return;
    }
    setPreview(data);

    if (loadForEdit) {
      setEditingId(questionId);
      setTopicCode(data.topicCode ?? "BIO-01");
      setChapter(data.originalChapter ?? "Cell Biology");
      setPromptText(extractPlainBlockText(data.blocks));
      const opts: Array<{ id: string; blocks: RenderableQuestion["blocks"] }> =
        data.options ?? [];
      setOptA(extractPlainBlockText(opts[0]?.blocks));
      setOptB(extractPlainBlockText(opts[1]?.blocks));
      setOptC(extractPlainBlockText(opts[2]?.blocks));
      setOptD(extractPlainBlockText(opts[3]?.blocks));
      const idxMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
      setCorrectIdx(idxMap[data.correctOptionId ?? "A"] ?? 0);
      setDifficulty(String(data.difficulty ?? 0));
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Scoped authoring"
        title="Question setter workbench"
        description="Author, preview, and edit your own unfrozen encrypted MCQs. Setters are strictly isolated from other setters' questions and paper assignments."
      />

      {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile
          label="My Question Bank"
          value={total}
          hint="Scoped to your setter ID"
        />
        <MetricTile
          label="Storage Security"
          value="AES-256-GCM"
          hint="Isolated stem + answer key envelopes"
        />
        <MetricTile
          label="Paper Exposure Cap"
          value="≤ 6 / paper"
          hint="Enforced at generation time"
        />
      </div>

      <Panel
        title={
          editingId
            ? `Edit unfrozen question · ${editingId}`
            : "Author single-correct MCQ"
        }
        subtitle="Payloads and answer keys are encrypted with separate domain-separated AAD envelopes before storage."
        rightSlot={
          editingId ? (
            <ActionButton variant="secondary" onClick={resetForm}>
              Cancel edit
            </ActionButton>
          ) : undefined
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <FieldLabel htmlFor="topic">Topic</FieldLabel>
              <SelectInput
                id="topic"
                value={topicCode}
                onChange={(e) => setTopicCode(e.target.value)}
              >
                {TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div>
              <FieldLabel htmlFor="chapter">Chapter</FieldLabel>
              <TextInput
                id="chapter"
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="diff">Difficulty b (-3 to +3)</FieldLabel>
              <TextInput
                id="diff"
                type="number"
                step="0.1"
                min="-3"
                max="3"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="prompt">Question prompt</FieldLabel>
            <TextArea
              id="prompt"
              rows={3}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="Enter unambiguous single-correct MCQ stem..."
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="optA">Option A</FieldLabel>
              <TextInput
                id="optA"
                value={optA}
                onChange={(e) => setOptA(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="optB">Option B</FieldLabel>
              <TextInput
                id="optB"
                value={optB}
                onChange={(e) => setOptB(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="optC">Option C</FieldLabel>
              <TextInput
                id="optC"
                value={optC}
                onChange={(e) => setOptC(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="optD">Option D</FieldLabel>
              <TextInput
                id="optD"
                value={optD}
                onChange={(e) => setOptD(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-48">
              <FieldLabel htmlFor="correct">Correct option</FieldLabel>
              <SelectInput
                id="correct"
                value={correctIdx}
                onChange={(e) => setCorrectIdx(Number(e.target.value))}
              >
                <option value={0}>Option A</option>
                <option value={1}>Option B</option>
                <option value={2}>Option C</option>
                <option value={3}>Option D</option>
              </SelectInput>
            </div>
            <ActionButton type="submit" variant="primary" disabled={busy}>
              {busy
                ? "Encrypting..."
                : editingId
                ? "Save updated version"
                : "Encrypt & submit question"}
            </ActionButton>
          </div>
        </form>
      </Panel>

      <Panel
        title="My submitted questions"
        subtitle="Filter by topic or chapter; frozen items cannot be modified."
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <TextInput
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search chapter or source ID..."
          />
          <SelectInput
            value={filterTopic}
            onChange={(e) => {
              setPage(1);
              setFilterTopic(e.target.value);
            }}
          >
            <option value="">All 10 topics</option>
            {TOPICS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </SelectInput>
          <div className="flex items-center justify-end gap-2">
            <ActionButton
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Prev
            </ActionButton>
            <span className="font-mono text-[11px] text-[#71717A]">
              Page {page}
            </span>
            <ActionButton
              variant="secondary"
              disabled={questions.length < 20}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </ActionButton>
          </div>
        </div>

        {questions.length === 0 ? (
          <EmptyState
            title="No questions found"
            description="No questions match the current filter for your setter account."
          />
        ) : (
          <div className="divide-y divide-[#27272A]">
            {questions.map((q) => (
              <div
                key={q.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[12px] text-[#FAFAFA]">
                    {q.topicCode} · {q.originalChapter}
                  </div>
                  <div className="font-mono text-[11px] text-[#71717A] truncate">
                    {q.id} · b={q.difficulty.toFixed(2)} · v{q.version}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusPill
                    tone={
                      q.validationStatus === "VALID" ||
                      q.validationStatus === "FROZEN"
                        ? "success"
                        : "warning"
                    }
                    label={q.validationStatus}
                  />
                  <ActionButton
                    variant="secondary"
                    onClick={() => handlePreview(q.id, false)}
                    className="px-2.5 py-1 text-[12px]"
                  >
                    Preview
                  </ActionButton>
                  {q.validationStatus !== "FROZEN" && (
                    <ActionButton
                      variant="secondary"
                      onClick={() => handlePreview(q.id, true)}
                      className="px-2.5 py-1 text-[12px]"
                    >
                      Edit
                    </ActionButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <DetailDrawer
        open={Boolean(preview)}
        title="Encrypted question preview"
        subtitle={preview ? `${preview.id} · ${preview.topicCode}` : undefined}
        onClose={() => setPreview(null)}
      >
        {preview && (
          <QuestionPreview
            question={preview}
            canViewAnswerKey={Boolean(preview.correctOptionId)}
            onClose={() => setPreview(null)}
          />
        )}
      </DetailDrawer>
    </div>
  );
}
