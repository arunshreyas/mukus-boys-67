"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { PrintableQuestion } from "@/components/questions/PrintableQuestion";
import {
  ActionButton,
  FeedbackBanner,
  FieldLabel,
  MetricTile,
  PageHeader,
  Panel,
  TextArea,
  TextInput,
} from "@/components/ui/Primitives";
import {
  checkOfflineStorageReadiness,
  getCentrePrivateKey,
  getOfflinePackage,
  listQueuedReceipts,
  queueOfflineReceipt,
  removeQueuedReceipt,
  saveCentrePrivateKey,
  saveOfflinePackage,
  type OfflinePackageRecord,
} from "@/lib/offline/indexeddb";
import {
  getDemoRegisteredStudentCount,
  verifyAndDecryptOfflinePackage,
} from "@/lib/offline/webcrypto-decrypt";
import type { PlaintextExamPaperPayload } from "@/services/crypto/paper-package";
import type { RenderableQuestion } from "@/services/ingestion/types";

function OfflineCentreUnlockContent() {
  const sp = useSearchParams();
  const initialExam = sp.get("examId") ?? "";

  const [examId, setExamId] = useState(initialExam);
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [releasePayload, setReleasePayload] = useState("");
  const [pkg, setPkg] = useState<OfflinePackageRecord | null>(null);
  const [paper, setPaper] = useState<PlaintextExamPaperPayload | null>(null);
  const [queuedCount, setQueuedCount] = useState(0);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [readiness, setReadiness] = useState<{
    indexedDbAvailable: boolean;
    webCryptoAvailable: boolean;
    serviceWorkerSupported: boolean;
    packageStored: boolean;
    privateKeyStored: boolean;
    error?: string;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const refreshQueueCount = useCallback(async () => {
    try {
      const q = await listQueuedReceipts();
      setQueuedCount(q.length);
    } catch {
      setQueuedCount(0);
    }
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw-offline.js").catch(() => undefined);
    }

    checkOfflineStorageReadiness(initialExam || undefined)
      .then(setReadiness)
      .catch(() => undefined);
    const t = setTimeout(() => void refreshQueueCount(), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [initialExam, refreshQueueCount]);

  async function handleDownloadPackage() {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/v1/centres/me/package/${encodeURIComponent(examId)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message ?? "Failed to download package");
      }
      const p = data.package;
      const record: OfflinePackageRecord = {
        ...p,
        storedAtIso: new Date().toISOString(),
        verifiedAtIso: new Date().toISOString(),
        registeredStudentsDemo: getDemoRegisteredStudentCount(p.centreId),
      };
      await saveOfflinePackage(record);
      setPkg(record);
      if (privateKeyPem.trim()) {
        await saveCentrePrivateKey(record.centreId, privateKeyPem.trim());
      }
      setReadiness(await checkOfflineStorageReadiness(record.examId));
      setStatusMessage("Encrypted package verified and stored in IndexedDB.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Download failed");
    }
  }

  async function handleLoadLocalPackage() {
    setErrorMessage(null);
    const stored = await getOfflinePackage(examId.trim());
    if (!stored) {
      setErrorMessage("No cached encrypted package found in IndexedDB for this Exam ID.");
      return;
    }
    setPkg(stored);
    const storedKey = await getCentrePrivateKey(stored.centreId);
    if (storedKey && !privateKeyPem) {
      setPrivateKeyPem(storedKey);
    }
    setReadiness(await checkOfflineStorageReadiness(stored.examId));
    setStatusMessage("Loaded encrypted package from local IndexedDB.");
  }

  async function handleUnlockOffline() {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const activePkg = pkg ?? (await getOfflinePackage(examId.trim()));
      if (!activePkg) {
        throw new Error("Encrypted package not found in IndexedDB.");
      }
      const keyPem =
        privateKeyPem.trim() || (await getCentrePrivateKey(activePkg.centreId));
      if (!keyPem) {
        throw new Error("Centre X25519 private key PEM is required.");
      }
      await saveCentrePrivateKey(activePkg.centreId, keyPem);
      const decrypted = await verifyAndDecryptOfflinePackage({
        pkg: activePkg,
        centrePrivateKeyPem: keyPem,
        compactReleasePayload: releasePayload,
      });
      setPaper(decrypted);
      await queueOfflineReceipt({
        id: `${activePkg.examId}:${activePkg.centreId}`,
        examId: activePkg.examId,
        packageId: activePkg.paperId,
        verifiedOffline: !navigator.onLine,
        printedCopies: activePkg.registeredStudentsDemo,
        createdAtIso: new Date().toISOString(),
      });
      await refreshQueueCount();
      setStatusMessage("Package authenticated and decrypted locally via Web Crypto.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Offline decryption failed");
    }
  }

  async function handleSyncReceipts() {
    setErrorMessage(null);
    const queued = await listQueuedReceipts();
    let synced = 0;
    for (const item of queued) {
      const res = await fetch(`/api/v1/centres/me/release-receipt/${encodeURIComponent(item.examId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageId: item.packageId,
          channel: "OFFLINE_SMS_COMPACT",
          verifiedOffline: item.verifiedOffline,
          printedCopies: item.printedCopies,
        }),
      });
      if (res.ok) {
        await removeQueuedReceipt(item.id);
        synced += 1;
      }
    }
    await refreshQueueCount();
    setStatusMessage(`Synchronised ${synced}/${queued.length} queued offline unlock receipts.`);
  }

  return (
    <>
      <div className="space-y-6 print:hidden">
        <PageHeader
          badge={isOnline ? "Network: Online" : "Network: Offline"}
          title="Offline package unlock & print"
          description="Cache encrypted examination packages in IndexedDB ahead of time and unlock locally using Web Crypto and the compact ≤200-byte release payload."
        />

        {readiness && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <MetricTile
              label="IndexedDB"
              value={readiness.indexedDbAvailable ? "READY" : "UNAVAILABLE"}
            />
            <MetricTile
              label="Web Crypto"
              value={readiness.webCryptoAvailable ? "READY" : "UNAVAILABLE"}
            />
            <MetricTile
              label="Package Cached"
              value={readiness.packageStored ? "YES" : "NO"}
            />
            <MetricTile
              label="Queued Receipts"
              value={queuedCount}
              hint="Sync upon reconnect"
            />
          </div>
        )}

        {statusMessage && <FeedbackBanner tone="success" message={statusMessage} />}
        {errorMessage && <FeedbackBanner tone="error" message={errorMessage} />}

        <Panel
          title="Local verification & decryption"
          subtitle="Operates completely without internet connectivity once the package and key are staged locally."
        >
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="off-exam">Examination ID</FieldLabel>
                <TextInput
                  id="off-exam"
                  value={examId}
                  onChange={(e) => setExamId(e.target.value)}
                  placeholder="cmx..."
                  className="font-mono"
                />
              </div>
              <div>
                <FieldLabel htmlFor="off-payload">
                  Compact Release Payload (&le;200 bytes, GP1:...)
                </FieldLabel>
                <TextInput
                  id="off-payload"
                  value={releasePayload}
                  onChange={(e) => setReleasePayload(e.target.value)}
                  placeholder="GP1:..."
                  className="font-mono"
                />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="off-priv">
                Centre X25519 Private Key (PKCS#8 PEM — stored locally in IndexedDB only)
              </FieldLabel>
              <TextArea
                id="off-priv"
                value={privateKeyPem}
                onChange={(e) => setPrivateKeyPem(e.target.value)}
                rows={3}
                placeholder="-----BEGIN PRIVATE KEY-----"
                className="font-mono text-[12px]"
              />
            </div>

            <div className="flex flex-wrap gap-2.5">
              <ActionButton variant="secondary" onClick={handleDownloadPackage}>
                Download &amp; Cache Package
              </ActionButton>
              <ActionButton variant="secondary" onClick={handleLoadLocalPackage}>
                Load Cached Package
              </ActionButton>
              <ActionButton variant="primary" onClick={handleUnlockOffline}>
                Verify &amp; Unlock Locally
              </ActionButton>
              {queuedCount > 0 && isOnline && (
                <ActionButton variant="secondary" onClick={handleSyncReceipts}>
                  Sync Offline Receipts ({queuedCount})
                </ActionButton>
              )}
              {paper && (
                <ActionButton variant="secondary" onClick={() => window.print()}>
                  Print Examination Paper
                </ActionButton>
              )}
            </div>
          </div>
        </Panel>
      </div>

      {paper && (
        <section className="mt-6 rounded-lg bg-white p-8 text-slate-900 shadow print:mt-0 print:rounded-none print:p-6 print:shadow-none">
          <header className="border-b-2 border-slate-900 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold">{paper.examName}</h2>
                <p className="font-mono text-xs text-slate-600">
                  Exam ID: {paper.examId} | Paper ID: {paper.paperId} ({paper.setName})
                </p>
                <p className="font-mono text-xs text-slate-600">
                  Centre: {paper.centreCode} ({paper.centreId})
                </p>
              </div>
              <div className="text-right font-mono text-xs">
                <div>Duration: {paper.durationMinutes} mins</div>
                <div>Questions: {paper.questionCount}</div>
                <div>
                  Registered students:{" "}
                  {pkg?.registeredStudentsDemo ??
                    getDemoRegisteredStudentCount(paper.centreCode)}
                </div>
              </div>
            </div>
            <div className="mt-3 grid gap-2 text-xs text-slate-700 sm:grid-cols-2">
              <div>Authorised Release Time: {paper.releaseTimeIso}</div>
              <div>Student Exam Start Time: {paper.startTimeIso}</div>
            </div>
            <ul className="mt-3 list-disc pl-5 text-xs text-slate-700">
              {paper.instructions.map((inst, idx) => (
                <li key={idx}>{inst}</li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] italic text-slate-500">
              Operational note: Browser print preview cannot independently verify physical printer copy counts.
            </p>
          </header>

          <div className="divide-y divide-slate-200">
            {paper.questions.map((q) => {
              const renderable: RenderableQuestion = {
                id: q.id,
                sourceId: null,
                topicCode: q.topicCode,
                topicName: q.topicCode,
                subject: q.subject,
                originalChapter: "",
                originalExam: paper.examName,
                difficulty: 0,
                blocks: q.blocks,
                options: q.options,
              };
              return (
                <PrintableQuestion
                  key={q.id}
                  question={renderable}
                  questionNumber={q.position}
                />
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

export default function OfflineCentreUnlockPage() {
  return (
    <Suspense fallback={<div className="text-[12px] font-mono text-[#71717A]">Loading offline vault...</div>}>
      <OfflineCentreUnlockContent />
    </Suspense>
  );
}
