"use client";

import React, { useEffect, useState } from "react";
import { PrintableQuestion } from "@/components/questions/PrintableQuestion";
import {
  checkOfflineStorageReadiness,
  getCentrePrivateKey,
  getOfflinePackage,
  queueOfflineReceipt,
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

export default function OfflineCentreUnlockPage() {
  const [examId, setExamId] = useState("");
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [releasePayload, setReleasePayload] = useState("");
  const [pkg, setPkg] = useState<OfflinePackageRecord | null>(null);
  const [paper, setPaper] = useState<PlaintextExamPaperPayload | null>(null);
  const [isOnline, setIsOnline] = useState(true);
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

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw-offline.js").catch(() => undefined);
    }

    checkOfflineStorageReadiness().then(setReadiness).catch(() => undefined);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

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
      setStatusMessage("Package authenticated and decrypted locally via Web Crypto.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Offline decryption failed");
    }
  }

  return (
    <main className="min-h-screen bg-[#090E17] p-6 text-slate-100 print:bg-white print:p-0 print:text-slate-900">
      <div className="mx-auto max-w-5xl space-y-6 print:hidden">
        <div className="rounded-lg border border-slate-800 bg-[#111B2B] p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold">
                Centre Offline Package Unlock &amp; Print
              </h1>
              <p className="text-sm text-slate-400">
                Pre-download encrypted package, verify offline readiness, and unlock at release time using the &le;200-byte release payload.
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 font-mono text-xs ${
                isOnline
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-amber-500/20 text-amber-300"
              }`}
            >
              {isOnline ? "NETWORK: ONLINE" : "NETWORK: OFFLINE"}
            </span>
          </div>

          {readiness && (
            <div className="mt-4 grid gap-2 rounded bg-slate-900/60 p-3 font-mono text-xs sm:grid-cols-3">
              <div>IndexedDB: {readiness.indexedDbAvailable ? "READY" : "UNAVAILABLE"}</div>
              <div>Web Crypto: {readiness.webCryptoAvailable ? "READY" : "UNAVAILABLE"}</div>
              <div>Package Cached: {readiness.packageStored ? "YES" : "NO"}</div>
            </div>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Examination ID
              </label>
              <input
                value={examId}
                onChange={(e) => setExamId(e.target.value)}
                placeholder="cmx..."
                className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Compact Release Payload (&le;200 bytes, GP1:...)
              </label>
              <input
                value={releasePayload}
                onChange={(e) => setReleasePayload(e.target.value)}
                placeholder="GP1:..."
                className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm"
              />
            </div>
          </div>

          <div className="mt-4">
            <label className="block text-xs font-medium text-slate-300">
              Centre X25519 Private Key (PKCS#8 PEM — kept locally in IndexedDB)
            </label>
            <textarea
              value={privateKeyPem}
              onChange={(e) => setPrivateKeyPem(e.target.value)}
              rows={3}
              placeholder="-----BEGIN PRIVATE KEY-----"
              className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs"
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleDownloadPackage}
              className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
            >
              Download &amp; Cache Package
            </button>
            <button
              type="button"
              onClick={handleLoadLocalPackage}
              className="rounded border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium hover:bg-slate-800"
            >
              Load Cached Package
            </button>
            <button
              type="button"
              onClick={handleUnlockOffline}
              className="rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
            >
              Verify &amp; Unlock Locally
            </button>
            {paper && (
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-white"
              >
                Print Examination Paper
              </button>
            )}
          </div>

          {statusMessage && (
            <p className="mt-3 text-sm text-emerald-400">{statusMessage}</p>
          )}
          {errorMessage && (
            <p className="mt-3 text-sm text-red-400">{errorMessage}</p>
          )}
        </div>
      </div>

      {paper && (
        <section className="mx-auto mt-6 max-w-4xl rounded-lg bg-white p-8 text-slate-900 shadow print:mt-0 print:max-w-none print:rounded-none print:p-6 print:shadow-none">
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
                  Registered students (DEMO):{" "}
                  {pkg?.registeredStudentsDemo ??
                    getDemoRegisteredStudentCount(paper.centreCode)}
                  . Required copies:{" "}
                  {pkg?.registeredStudentsDemo ??
                    getDemoRegisteredStudentCount(paper.centreCode)}
                  .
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
                topicCode: q.topicCode,
                topicName: q.topicCode,
                subject: q.subject,
                originalChapter: "",
                originalExam: paper.examName,
                difficulty: 0,
                blocks: q.blocks,
                options: q.options,
                hasImages: q.hasImages,
                hasMathML: q.hasMathML,
                hasHtml: q.hasHtml,
                version: q.version,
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
    </main>
  );
}
