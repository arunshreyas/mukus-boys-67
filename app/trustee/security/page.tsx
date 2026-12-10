"use client";

import React, { useEffect, useState } from "react";
import {
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/ui/Primitives";

interface ApprovalItem {
  id: string;
  examId: string;
  shareIndex: number;
  commitmentHash: string;
  signingKeyFingerprint: string;
  approvedAt: string;
  revokedAt: string | null;
  exam: { name: string; status: string };
}

interface IncidentItem {
  id: string;
  incidentType: string;
  severity: string;
  status: string;
  description: string;
  detectedAt: string;
}

export default function TrusteeSecurityPage() {
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [incidents, setIncidents] = useState<IncidentItem[]>([]);

  useEffect(() => {
    fetch("/api/v1/trustee/overview")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setApprovals(d.myApprovals ?? []);
          setIncidents(d.incidents ?? []);
        }
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Governance accountability"
        title="My approvals & security alerts"
        description="Immutable record of your signed threshold approvals and relevant security incidents reported by the release and commitment monitors."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <Panel title="My previous approval decisions">
          {approvals.length === 0 ? (
            <EmptyState
              title="No approvals submitted yet"
              description="Approved frozen commitments signed under your TRUSTEE identity appear here."
            />
          ) : (
            <div className="divide-y divide-[#27272A]">
              {approvals.map((app) => (
                <div key={app.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[#FAFAFA]">
                      {app.exam.name}
                    </span>
                    <StatusPill
                      tone={app.revokedAt ? "danger" : "success"}
                      label={app.revokedAt ? "REVOKED" : `Share #${app.shareIndex}`}
                    />
                  </div>
                  <div className="font-mono text-[11px] text-[#71717A] break-all">
                    Commitment: {app.commitmentHash}
                  </div>
                  <div className="font-mono text-[11px] text-[#A1A1AA]">
                    Signed {app.approvedAt.slice(0, 19).replace("T", " ")} UTC
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Relevant security incidents (Read-Only)">
          {incidents.length === 0 ? (
            <EmptyState
              title="No security incidents recorded"
              description="Premature release denials and mismatched approval attempts appear here."
            />
          ) : (
            <div className="divide-y divide-[#27272A]">
              {incidents.map((inc) => (
                <div key={inc.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[12px] text-[#FAFAFA]">
                      {inc.incidentType}
                    </span>
                    <StatusPill
                      tone={inc.severity === "CRITICAL" || inc.severity === "HIGH" ? "danger" : "warning"}
                      label={`${inc.severity} · ${inc.status}`}
                    />
                  </div>
                  <p className="text-[12px] text-[#A1A1AA]">{inc.description}</p>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
