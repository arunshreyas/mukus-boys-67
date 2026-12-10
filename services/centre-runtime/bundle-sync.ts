import fs from "node:fs";
import path from "node:path";
import { verifyEncryptedPackageIntegrity } from "@/services/crypto/paper-package";
import type { CentrePreDistributionBundle } from "@/services/centre-runtime/local-lan-server";

export function verifyAndPersistCentreBundle(params: {
  bundle: CentrePreDistributionBundle;
  packageSigningPublicKeyPem: string;
  expectedCentreCode?: string;
  targetPath: string;
}) {
  const { bundle, packageSigningPublicKeyPem, expectedCentreCode, targetPath } = params;

  if (bundle.exam.id !== bundle.encryptedPackage.examId) {
    throw new Error("BUNDLE_EXAM_MISMATCH: Bundle exam does not match signed package");
  }
  if (bundle.centre.id !== bundle.encryptedPackage.centreId) {
    throw new Error("CROSS_CENTRE_BUNDLE_REJECTED: Bundle centre ID does not match encrypted package centreId");
  }
  if (expectedCentreCode && bundle.centre.code !== expectedCentreCode) {
    throw new Error(
      `CROSS_CENTRE_BUNDLE_REJECTED: Expected ${expectedCentreCode}, received ${bundle.centre.code}`
    );
  }

  const integrity = verifyEncryptedPackageIntegrity(
    {
      examId: bundle.encryptedPackage.examId,
      centreId: bundle.encryptedPackage.centreId,
      paperId: bundle.encryptedPackage.paperId,
      packageVersion: bundle.encryptedPackage.packageVersion,
      ciphertextBase64: bundle.encryptedPackage.ciphertextBase64,
      ciphertextSha256: bundle.encryptedPackage.ciphertextSha256,
      manifestJson: bundle.encryptedPackage.manifestJson,
      manifestHash: bundle.encryptedPackage.manifestHash,
      manifestSignature: bundle.encryptedPackage.manifestSignature,
      publicKeyFingerprint: bundle.encryptedPackage.publicKeyFingerprint,
      commitmentHash: bundle.encryptedPackage.commitmentHash,
    },
    packageSigningPublicKeyPem
  );

  if (!integrity.valid) {
    throw new Error(`BUNDLE_INTEGRITY_FAILED: ${integrity.reason ?? "invalid signature or checksum"}`);
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  const fd = fs.openSync(tmpPath, "w", 0o600);
  try {
    fs.writeSync(fd, JSON.stringify(bundle, null, 2), 0, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, targetPath);

  return { verified: true, targetPath, ciphertextSha256: bundle.encryptedPackage.ciphertextSha256 };
}

export async function loadOrFetchCentreBundle(params: {
  bundlePath?: string;
  centralUrl?: string;
  examId?: string;
  authToken?: string;
  packageSigningPublicKeyPem: string;
  expectedCentreCode?: string;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ bundle: CentrePreDistributionBundle; bundlePath: string; resumedFromDisk: boolean }> {
  const fetchFn = params.fetchImpl ?? fetch;
  const authHeaders: Record<string, string> = params.authToken && /^[a-f0-9]{64}$/.test(params.authToken)
    ? { "x-centre-runtime-token": params.authToken }
    : { Authorization: `Bearer ${params.authToken}` };

  if (params.bundlePath && fs.existsSync(params.bundlePath)) {
    const bundle = JSON.parse(fs.readFileSync(params.bundlePath, "utf8")) as CentrePreDistributionBundle;
    if (params.examId && bundle.exam.id !== params.examId) throw new Error("Cached bundle belongs to a different exam");
    verifyAndPersistCentreBundle({
      bundle,
      packageSigningPublicKeyPem: params.packageSigningPublicKeyPem,
      expectedCentreCode: params.expectedCentreCode,
      targetPath: params.bundlePath,
    });
    return { bundle, bundlePath: params.bundlePath, resumedFromDisk: true };
  }

  if (!params.centralUrl || !params.examId || !params.authToken) {
    throw new Error(
      "Provide --bundle <centre-bundle.json> or --central-url, --exam-id, and CENTRE_RUNTIME_AUTH_TOKEN"
    );
  }

  const baseUrl = params.centralUrl.replace(/\/+$/, "");
  const maxRetries = params.maxRetries ?? 3;
  let lastError: Error | null = null;
  let bundle: CentrePreDistributionBundle | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchFn(`${baseUrl}/api/v1/centres/me/exams/${params.examId}/bundle`, {
        headers: authHeaders,
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Bundle fetch failed (${res.status}): ${text.slice(0, 200)}`);
      }
      const payload = (await res.json()) as { bundle?: CentrePreDistributionBundle };
      if (!payload.bundle) {
        throw new Error("Central bundle response missing bundle payload");
      }
      if (payload.bundle.exam.id !== params.examId) throw new Error("Downloaded bundle belongs to a different exam");
      bundle = payload.bundle;
      break;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error("Bundle download error");
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, attempt * 250));
      }
    }
  }

  if (!bundle) {
    throw lastError ?? new Error("Bundle download failed");
  }

  const targetPath =
    params.bundlePath ??
    path.join(process.cwd(), "data", "centre-runtime", bundle.centre.code, `${bundle.exam.id}.bundle.json`);

  verifyAndPersistCentreBundle({
    bundle,
    packageSigningPublicKeyPem: params.packageSigningPublicKeyPem,
    expectedCentreCode: params.expectedCentreCode,
    targetPath,
  });

  // Best-effort download/verification acknowledgement to central server
  await fetchFn(`${baseUrl}/api/v1/centres/me/package/${bundle.exam.id}/acknowledge`, {
    method: "POST",
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ verified: true, packageId: bundle.encryptedPackage.id }),
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  }).catch(() => undefined);

  return { bundle, bundlePath: targetPath, resumedFromDisk: false };
}
