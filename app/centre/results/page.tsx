"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  EmptyState,
  FieldLabel,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
} from "@/components/ui/Primitives";

interface RosterRow {
  id: string;
  rollNumber: string;
  fullName: string;
  seatNumber: number | null;
  attendanceStatus: string;
  attempt: { attemptStatus: string; syncStatus: string } | null;
  result: { score: number; maxScore: number; publicationStatus: string } | null;
}

interface SyncBatch {
  id: string;
  batchId: string;
  status: string;
  acceptedCount: number;
  duplicateCount: number;
  conflictCount: number;
  receivedAt: string;
}

function CentreResultsContent() {
  const sp = useSearchParams();
  const initialId = sp.get("examId") ?? "";

  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [selectedExamId, setSelectedExamId] = useState(initialId);
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [syncRecords, setSyncRecords] = useState<SyncBatch[]>([]);

  const loadData = useCallback(async (examId: string) => {
    if (!examId) return;
    const res = await fetch(`/api/v1/centres/me/exams/${examId}/roster`);
    if (res.ok) {
      const d = await res.json();
      setRoster(d.candidates ?? []);
      setSyncRecords(d.syncRecords ?? []);
    }
  }, []);

  useEffect(() => {
    fetch("/api/v1/exams?page=1&pageSize=20")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = d?.items ?? [];
        setExams(list);
        setSelectedExamId((prev) => prev || list[0]?.id || "");
      });
  }, []);

  useEffect(() => {
    if (!selectedExamId) return;
    const t = setTimeout(() => void loadData(selectedExamId), 0);
    return () => clearTimeout(t);
  }, [selectedExamId, loadData]);

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Centre submissions & sync"
        title="Workstation submissions & evaluation status"
        description="Track centrally received digital submissions, offline LAN sync batches, and publication states for candidates seated at this centre. Answer keys never leave central evaluation."
      />

      <Panel title="Select examination">
        <div className="max-w-md">
          <FieldLabel htmlFor="ctr-res-ex">Examination</FieldLabel>
          <SelectInput
            id="ctr-res-ex"
            value={selectedExamId}
            onChange={(e) => setSelectedExamId(e.target.value)}
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.status})
              </option>
            ))}
          </SelectInput>
        </div>
      </Panel>

      <Panel title={`Candidate submissions (${roster.length})`}>
        {roster.length === 0 ? (
          <EmptyState title="No roster candidates" description="Roster candidates for this exam appear here." />
        ) : (
          <div className="divide-y divide-[#27272A]">
            {roster.map((c) => (
              <div key={c.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <div>
                  <span className="font-medium text-[#FAFAFA]">{c.fullName}</span>{" "}
                  <span className="font-mono text-[#71717A]">
                    ({c.rollNumber} · Seat #{c.seatNumber ?? "—"})
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono">
                  <StatusPill label={c.attempt?.attemptStatus ?? "NOT_STARTED"} />
                  <StatusPill
                    tone={c.attempt?.syncStatus === "CONFLICT_FLAGGED" ? "danger" : "neutral"}
                    label={c.attempt?.syncStatus ?? "UNSYNCED"}
                  />
                  {c.result && (
                    <StatusPill
                      tone={c.result.publicationStatus === "PUBLISHED" ? "success" : "warning"}
                      label={`${c.result.score}/${c.result.maxScore} · ${c.result.publicationStatus}`}
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel title={`Offline LAN sync batches (${syncRecords.length})`}>
        {syncRecords.length === 0 ? (
          <div className="text-[13px] text-[#A1A1AA]">No offline LAN sync batches recorded for this examination.</div>
        ) : (
          <div className="space-y-2 font-mono text-[12px]">
            {syncRecords.map((b) => (
              <div key={b.id} className="rounded border border-[#27272A] bg-[#09090B] p-3 flex justify-between">
                <span>
                  {b.batchId} · accepted {b.acceptedCount} · conflicts {b.conflictCount}
                </span>
                <StatusPill tone={b.conflictCount > 0 ? "danger" : "success"} label={b.status} />
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

export default function CentreResultsPage() {
  return (
    <Suspense fallback={<div className="font-mono text-[12px] text-[#A1A1AA]">Loading centre submissions...</div>}>
      <CentreResultsContent />
    </Suspense>
  );
}
