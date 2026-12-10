"use client";

import React, { useEffect, useState } from "react";
import {
  FeedbackBanner,
  LoadingSkeleton,
  MetricTile,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/ui/Primitives";

interface SettingsData {
  environment: Record<string, string | boolean>;
  policyDefaults: {
    paperQuestionCount: number;
    topicsRequired: number;
    questionsPerTopic: number;
    maxQuestionsPerSetter: number;
    irtSpreadThreshold: number;
    trusteeThreshold: string;
    generationLeadHours: number;
    distributionLeadMinutes: number;
    offlinePayloadLimitBytes: number;
    heartbeatIntervalSeconds: number;
    heartbeatTimeoutSeconds: number;
  };
  bankHealth: {
    topicsCount: number;
    questionsCount: number;
    settersCount: number;
    centresCount: number;
    activeCentreCredentials: number;
    sampleDecryptHealthy: boolean;
    sampleDecryptDiagnostic: string;
  };
}

export default function TrusteeSettingsPage() {
  const [data, setData] = useState<SettingsData | null>(null);

  useEffect(() => {
    fetch("/api/v1/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.policyDefaults) setData(d);
      });
  }, []);

  return (
    <div className="space-y-8">
      <PageHeader
        badge="Policy & Cryptographic Boundaries"
        title="System settings & readiness"
        description="Read-only operational policy constraints and secret-free environment boundary status. Cryptographic controls cannot be relaxed from settings."
      />

      {!data ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <>
          {!data.bankHealth.sampleDecryptHealthy && (
            <FeedbackBanner
              tone="error"
              message={`Question bank key mismatch detected on latest DB record: ${data.bankHealth.sampleDecryptDiagnostic}. Set QUESTION_ENCRYPTION_KEY matching the key used during Phase 1 ingestion to decrypt pre-existing rows.`}
            />
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile label="Questions / Topics" value={`${data.bankHealth.questionsCount} / ${data.bankHealth.topicsCount}`} />
            <MetricTile label="Setters Provisioned" value={data.bankHealth.settersCount} />
            <MetricTile label="Registered Centres" value={data.bankHealth.centresCount} />
            <MetricTile label="Active Centre X25519 Keys" value={data.bankHealth.activeCentreCredentials} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Panel
              title="Non-negotiable examination defaults"
              subtitle="Hardcoded domain invariants from specification"
            >
              <dl className="grid grid-cols-2 gap-3 text-[12px]">
                <div>
                  <dt className="font-mono text-[#71717A]">PAPER STRUCTURE</dt>
                  <dd className="font-mono text-[#FAFAFA] mt-0.5">
                    {data.policyDefaults.paperQuestionCount} Qs ({data.policyDefaults.questionsPerTopic}/topic × {data.policyDefaults.topicsRequired})
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[#71717A]">SETTER EXPOSURE CAP</dt>
                  <dd className="font-mono text-[#FAFAFA] mt-0.5">≤ {data.policyDefaults.maxQuestionsPerSetter} Qs/paper</dd>
                </div>
                <div>
                  <dt className="font-mono text-[#71717A]">IRT SPREAD THRESHOLD</dt>
                  <dd className="font-mono text-[#FAFAFA] mt-0.5">≤ {data.policyDefaults.irtSpreadThreshold} marks</dd>
                </div>
                <div>
                  <dt className="font-mono text-[#71717A]">TRUSTEE QUORUM</dt>
                  <dd className="font-mono text-[#FAFAFA] mt-0.5">{data.policyDefaults.trusteeThreshold}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[#71717A]">SCHEDULE LEAD TARGETS</dt>
                  <dd className="font-mono text-[#FAFAFA] mt-0.5">
                    Gen T-{data.policyDefaults.generationLeadHours}h · Dist T-{data.policyDefaults.distributionLeadMinutes}m
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[#71717A]">OFFLINE PAYLOAD LIMIT</dt>
                  <dd className="font-mono text-[#FAFAFA] mt-0.5">
                    ≤ {data.policyDefaults.offlinePayloadLimitBytes} bytes
                  </dd>
                </div>
              </dl>
            </Panel>

            <Panel
              title="Cryptographic & service key boundaries"
              subtitle="Boolean configuration presence only — raw secrets are never exposed"
            >
              <div className="space-y-2 text-[12px]">
                {Object.entries(data.environment).map(([k, v]) => (
                  <div
                    key={k}
                    className="flex items-center justify-between rounded border border-[#27272A] bg-[#09090B] px-3 py-2"
                  >
                    <span className="font-mono text-[#A1A1AA]">{k}</span>
                    {typeof v === "boolean" ? (
                      <StatusPill
                        tone={v ? "success" : "warning"}
                        label={v ? "CONFIGURED" : "DEV FALLBACK / UNSET"}
                      />
                    ) : (
                      <StatusPill label={String(v)} />
                    )}
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
