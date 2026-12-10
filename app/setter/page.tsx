"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PortalShell } from "@/components/ui/PortalShell";
import {
  ActionButton,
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

const SETTER_NAV = [
  { href: "/setter", label: "My Questions" },
  { href: "/portal", label: "Portal Switcher" },
] as const;

const TOPICS = [
  "BIO-01", "BIO-02", "BIO-03", "BIO-04", "BIO-05",
  "BIO-06", "BIO-07", "BIO-08", "BIO-09", "BIO-10",
];

export default function SetterPortalPage() {
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [preview, setPreview] = useState<RenderableQuestion | null>(null);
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

  const loadQuestions = useCallback(async () => {
    const res = await fetch("/api/v1/questions?page=1&pageSize=25");
    if (res.ok) {
      const data = await res.json();
      setQuestions(data.items ?? []);
      setTotal(data.total ?? 0);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadQuestions();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadQuestions]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch("/api/v1/questions", {
      method: "POST",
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
        message: data?.error?.message ?? "Failed to author question",
      });
      return;
    }
    setPromptText("");
    setOptA("");
    setOptB("");
    setOptC("");
    setOptD("");
    setFeedback({ tone: "success", message: `Encrypted question ${data.question.id} created.` });
    loadQuestions();
  }

  async function handlePreview(questionId: string) {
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
  }

  return (
    <PortalShell roleLabel="SETTER" navItems={SETTER_NAV}>
      <div className="space-y-8">
        <PageHeader
          badge="Scoped authoring"
          title="Question setter workspace"
          description="Author and preview your own encrypted examination questions. Setters cannot view other setters' items or final centre paper assignments."
        />

        {feedback && <FeedbackBanner tone={feedback.tone} message={feedback.message} />}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <MetricTile label="My Questions" value={total} hint="Assigned to your setter ID" />
          <MetricTile label="Encryption" value="AES-256-GCM" hint="Isolated payload + answer key" />
          <MetricTile label="Visibility Scope" value="Own Only" hint="Enforced server-side" />
        </div>

        <Panel
          title="Author single-correct MCQ"
          subtitle="Payloads and answer keys are encrypted with separate AAD envelopes before storage."
        >
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <FieldLabel htmlFor="topic">Topic</FieldLabel>
                <SelectInput
                  id="topic"
                  value={topicCode}
                  onChange={(e) => setTopicCode(e.target.value)}
                >
                  {TOPICS.map((t) => (
                    <option key={t} value={t}>{t}</option>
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
                <TextInput id="optA" value={optA} onChange={(e) => setOptA(e.target.value)} required />
              </div>
              <div>
                <FieldLabel htmlFor="optB">Option B</FieldLabel>
                <TextInput id="optB" value={optB} onChange={(e) => setOptB(e.target.value)} required />
              </div>
              <div>
                <FieldLabel htmlFor="optC">Option C</FieldLabel>
                <TextInput id="optC" value={optC} onChange={(e) => setOptC(e.target.value)} required />
              </div>
              <div>
                <FieldLabel htmlFor="optD">Option D</FieldLabel>
                <TextInput id="optD" value={optD} onChange={(e) => setOptD(e.target.value)} required />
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
              <ActionButton type="submit" variant="primary">
                Encrypt &amp; submit question
              </ActionButton>
            </div>
          </form>
        </Panel>

        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-4 items-start">
          <Panel title="My submitted questions" subtitle="Scoped to your authenticated setter account.">
            {questions.length === 0 ? (
              <EmptyState
                title="No questions found"
                description="Sign in with a SETTER account or author a question above."
              />
            ) : (
              <div className="divide-y divide-[#27272A]">
                {questions.map((q) => (
                  <div
                    key={q.id}
                    className="py-3 flex items-center justify-between gap-3"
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
                        tone={q.validationStatus === "VALID" || q.validationStatus === "FROZEN" ? "success" : "warning"}
                        label={q.validationStatus}
                      />
                      <ActionButton
                        variant="secondary"
                        onClick={() => handlePreview(q.id)}
                        className="px-2.5 py-1 text-[12px]"
                      >
                        Preview
                      </ActionButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Authorised preview" subtitle="Rendered without exposing decryption keys.">
            {preview ? (
              <QuestionPreview
                question={preview}
                canViewAnswerKey={false}
                onClose={() => setPreview(null)}
              />
            ) : (
              <EmptyState
                title="Select a question"
                description="Click Preview on any of your own questions to inspect formatting."
              />
            )}
          </Panel>
        </div>
      </div>
    </PortalShell>
  );
}
