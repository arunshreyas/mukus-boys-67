"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ActionButton,
  EmptyState,
  FieldLabel,
  MetricTile,
  PageHeader,
  Panel,
  SelectInput,
  StatusPill,
} from "@/components/ui/Primitives";

interface ReadinessData {
  examId: string;
  name: string;
  status: string;
  releaseTime: string;
  commitment: { commitmentHash: string; signingKeyId: string; createdAt: string } | null;
  commitmentVerification: { verified: boolean; signatureValid: boolean; failures: string[] };
  approvals: Array<{
    id: string;
    shareIndex: number;
    approvedAt: string;
    trustee: { name: string; email: string | null };
  }>;
  approvalCount: number;
  requiredApprovals: number;
  thresholdReached: boolean;
  tta: { status: string; authorizedAt: string; signatureValid: boolean } | null;
  distributionCounts: Record<string, number>;
  blockers: string[];
  readyToRelease: boolean;
}

function TrusteeCommitmentsContent() {
  const searchParams = useSearchParams();
  const initialExamId = searchParams.get("examId") ?? "";
  const [exams, setExams] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [selectedId, setSelectedId] = useState(initialExamId);
  const [data, setData] = useState<ReadinessData | null>(null);
  const [verifyingDeep, setVerifyingDeep] = useState(false);

  useEffect(() => {
    fetch("/api/v1/exams")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = d?.items ?? [];
        setExams(list);
        if (!initialExamId && list[0]) setSelectedId(list[0].id);
      })
      .catch(() => undefined);
  }, [initialExamId]);

  const loadReadiness = useCallback(async (examId: string, deep = false) => {
    if (!examId) return;
    if (deep) setVerifyingDeep(true);
    try {
      const res = await fetch(
        `/api/v1/exams/${examId}/release-readiness${deep ? "?deepVerify=true" : ""}`
      );
      if (res.ok) setData(await res.json());
    } finally {
      if (deep) setVerifyingDeep(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const t = setTimeout(() => void loadReadiness(selectedId), 0);
    return () => clearTimeout(t);
  }, [selectedId, loadReadiness]);

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Cryptographic commitment view"
        title="Commitments & release readiness"
        description="Independently verify Ed25519 assignment commitments, trustee co-signers, package distribution counts, and Trusted-Time Authority release status."
      />

      <Panel title="Select examination">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="w-full max-w-md">
            <FieldLabel htmlFor="tc-exam">Examination</FieldLabel>
            <SelectInput
              id="tc-exam"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {exams.length === 0 && <option value="">No examinations</option>}
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.status})
                </option>
              ))}
            </SelectInput>
          </div>
          {selectedId && (
            <ActionButton
              variant="secondary"
              disabled={verifyingDeep}
              onClick={() => void loadReadiness(selectedId, true)}
            >
              {verifyingDeep ? "Verifying 45k assignments..." : "Deep verify manifest"}
            </ActionButton>
          )}
        </div>
      </Panel>

      {!data ? (
        <EmptyState
          title="Select an examination"
          description="Choose an examination to inspect its frozen commitment and release readiness."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="Signature"
              value={data.commitmentVerification.signatureValid ? "VALID" : "UNVERIFIED"}
              hint={data.commitment?.signingKeyId ?? "Not frozen"}
            />
            <MetricTile
              label="Threshold"
              value={`${data.approvalCount} / ${data.requiredApprovals}`}
              hint={data.thresholdReached ? "Quorum reached" : "Pending approvals"}
            />
            <MetricTile
              label="Time Gate"
              value={data.tta ? data.tta.status : "LOCKED (< T)"}
              hint={`Release ${data.releaseTime.slice(0, 16).replace("T", " ")} UTC`}
            />
            <MetricTile
              label="Release Status"
              value={data.readyToRelease ? "READY" : "GATED"}
              hint={`${data.blockers.length} blocking conditions`}
            />
          </div>

          <Panel title="Release gate diagnostics">
            {data.blockers.length === 0 ? (
              <StatusPill tone="success" label="ALL RELEASE PRECONDITIONS SATISFIED" />
            ) : (
              <ul className="space-y-2">
                {data.blockers.map((b, i) => (
                  <li
                    key={i}
                    className="rounded border border-[#27272A] bg-[#09090B] px-3 py-2 font-mono text-[12px] text-[#FCD34D]"
                  >
                    {b}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

export default function TrusteeCommitmentsPage() {
  return (
    <Suspense fallback={<div className="font-mono text-[12px] text-[#A1A1AA]">Loading commitments...</div>}>
      <TrusteeCommitmentsContent />
    </Suspense>
  );
}
