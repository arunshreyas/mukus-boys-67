"use client";

import React, { useEffect, useState } from "react";
import {
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/ui/Primitives";

interface QuestionRow {
  topicCode: string;
  topicName: string;
  difficulty: number;
  validationStatus: string;
}

const ALL_TOPICS = [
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

export default function SetterCoveragePage() {
  const [items, setItems] = useState<QuestionRow[] | null>(null);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    fetch("/api/v1/questions?page=1&pageSize=100")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setItems(d?.items ?? []);
        setTotal(d?.total ?? 0);
      });
  }, []);

  if (!items) {
    return (
      <div className="space-y-6">
        <PageHeader badge="Setter Analytics" title="Topic coverage & balance" />
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  const byTopic = new Map<string, QuestionRow[]>();
  for (const t of ALL_TOPICS) byTopic.set(t, []);
  for (const q of items) {
    const arr = byTopic.get(q.topicCode) ?? [];
    arr.push(q);
    byTopic.set(q.topicCode, arr);
  }

  const frozenCount = items.filter((i) => i.validationStatus === "FROZEN").length;

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Own contributions only"
        title="Topic coverage & contribution limits"
        description="Inspect your personal contribution balance across the ten topics (7–8 questions/topic target for balanced 40-setter bank). No other setters' counts or assignments are shown."
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile label="Total Contributed" value={total} hint="Target: 75 items per setter" />
        <MetricTile label="Frozen Items" value={frozenCount} hint="Immutable after commitment" />
        <MetricTile label="Per-Paper Cap" value="≤ 6 items" hint="Across all 500 centre papers" />
      </div>

      <Panel
        title="My topic distribution (BIO-01 to BIO-10)"
        subtitle="Balanced distribution helps the IRT fairness solver satisfy ≤ 0.5 mark spread"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {ALL_TOPICS.map((code) => {
            const rows = byTopic.get(code) ?? [];
            const avgDiff =
              rows.length > 0
                ? (rows.reduce((s, r) => s + r.difficulty, 0) / rows.length).toFixed(2)
                : "—";
            return (
              <div
                key={code}
                className="rounded border border-[#27272A] bg-[#09090B] p-3 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-mono text-[13px] text-[#FAFAFA]">{code}</div>
                  <div className="font-mono text-[11px] text-[#71717A]">
                    Mean b: {avgDiff}
                  </div>
                </div>
                <StatusPill
                  tone={rows.length >= 7 ? "success" : "warning"}
                  label={`${rows.length} questions`}
                />
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}
