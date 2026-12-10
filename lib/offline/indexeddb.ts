export interface OfflinePackageRecord {
  examId: string;
  centreId: string;
  paperId: string;
  packageVersion: number;
  algorithm: string;
  protocolVersion: string;
  ephemeralPublicKeyPem: string;
  ivBase64: string;
  authTagBase64: string;
  aad: string;
  ciphertextBase64: string;
  ciphertextSha256: string;
  assetHashes: Record<string, string>;
  manifest: {
    manifestVersion: string;
    protocolVersion: string;
    examId: string;
    centreId: string;
    paperId: string;
    packageVersion: number;
    commitmentHash: string;
    ciphertextSha256: string;
    centrePublicKeyFingerprint: string;
    ephemeralPublicKeyPem: string;
    releaseAuthorityPublicKeyPem: string;
    releaseAuthorityFingerprint: string;
  };
  manifestHash: string;
  manifestSignature: string;
  signingKeyId: string;
  publicKeyFingerprint: string;
  commitmentHash: string;
  storedAtIso: string;
  verifiedAtIso: string | null;
  registeredStudentsDemo: number;
}

export interface QueuedOfflineReceipt {
  id: string;
  examId: string;
  packageId: string;
  verifiedOffline: boolean;
  printedCopies: number;
  createdAtIso: string;
}

const DB_NAME = "ghost-paper-offline-db";
const DB_VERSION = 1;
const STORE_PACKAGES = "packages";
const STORE_KEYS = "centreKeys";
const STORE_RECEIPTS = "queuedReceipts";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this browser/context"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PACKAGES)) {
        db.createObjectStore(STORE_PACKAGES, { keyPath: "examId" });
      }
      if (!db.objectStoreNames.contains(STORE_KEYS)) {
        db.createObjectStore(STORE_KEYS, { keyPath: "centreId" });
      }
      if (!db.objectStoreNames.contains(STORE_RECEIPTS)) {
        db.createObjectStore(STORE_RECEIPTS, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error("Failed to open offline IndexedDB"));
  });
}

export async function saveOfflinePackage(pkg: OfflinePackageRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PACKAGES, "readwrite");
    tx.objectStore(STORE_PACKAGES).put(pkg);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOfflinePackage(
  examId: string
): Promise<OfflinePackageRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PACKAGES, "readonly");
    const req = tx.objectStore(STORE_PACKAGES).get(examId);
    req.onsuccess = () => resolve((req.result as OfflinePackageRecord) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function listOfflinePackages(): Promise<OfflinePackageRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PACKAGES, "readonly");
    const req = tx.objectStore(STORE_PACKAGES).getAll();
    req.onsuccess = () => resolve((req.result as OfflinePackageRecord[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCentrePrivateKey(
  centreId: string,
  privateKeyPem: string
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_KEYS, "readwrite");
    tx.objectStore(STORE_KEYS).put({ centreId, privateKeyPem });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCentrePrivateKey(
  centreId: string
): Promise<string | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KEYS, "readonly");
    const req = tx.objectStore(STORE_KEYS).get(centreId);
    req.onsuccess = () =>
      resolve(
        (req.result as { centreId: string; privateKeyPem: string } | undefined)
          ?.privateKeyPem ?? null
      );
    req.onerror = () => reject(req.error);
  });
}

export async function queueOfflineReceipt(
  receipt: QueuedOfflineReceipt
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, "readwrite");
    tx.objectStore(STORE_RECEIPTS).put(receipt);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listQueuedReceipts(): Promise<QueuedOfflineReceipt[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, "readonly");
    const req = tx.objectStore(STORE_RECEIPTS).getAll();
    req.onsuccess = () => resolve((req.result as QueuedOfflineReceipt[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function removeQueuedReceipt(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_RECEIPTS, "readwrite");
    tx.objectStore(STORE_RECEIPTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function checkOfflineStorageReadiness(examId?: string): Promise<{
  indexedDbAvailable: boolean;
  webCryptoAvailable: boolean;
  serviceWorkerSupported: boolean;
  packageStored: boolean;
  privateKeyStored: boolean;
  error?: string;
}> {
  const indexedDbAvailable = typeof indexedDB !== "undefined";
  const webCryptoAvailable =
    typeof crypto !== "undefined" && typeof crypto.subtle !== "undefined";
  const serviceWorkerSupported =
    typeof navigator !== "undefined" && "serviceWorker" in navigator;

  if (!indexedDbAvailable) {
    return {
      indexedDbAvailable: false,
      webCryptoAvailable,
      serviceWorkerSupported,
      packageStored: false,
      privateKeyStored: false,
      error: "IndexedDB unavailable (private browsing or restricted context)",
    };
  }

  try {
    const pkgs = await listOfflinePackages();
    const target = examId ? pkgs.find((p) => p.examId === examId) : pkgs[0];
    const hasKey = target
      ? Boolean(await getCentrePrivateKey(target.centreId))
      : false;
    return {
      indexedDbAvailable: true,
      webCryptoAvailable,
      serviceWorkerSupported,
      packageStored: Boolean(target),
      privateKeyStored: hasKey,
    };
  } catch (err) {
    return {
      indexedDbAvailable: false,
      webCryptoAvailable,
      serviceWorkerSupported,
      packageStored: false,
      privateKeyStored: false,
      error: err instanceof Error ? err.message : "Storage check failed",
    };
  }
}
