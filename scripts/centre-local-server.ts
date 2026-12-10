import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import {
  createLocalCentreHttpServer,
  LocalCentreRuntimeEngine,
} from "@/services/centre-runtime/local-lan-server";
import { loadOrFetchCentreBundle } from "@/services/centre-runtime/bundle-sync";

import { createCentreCentralClient, createCentreSyncTick } from "@/services/centre-runtime/central-sync";

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

async function main() {
  const bundlePathArg = getArg("--bundle");
  const centralUrl = getArg("--central-url") ?? process.env.CENTRE_RUNTIME_CENTRAL_URL;
  const examId = getArg("--exam-id") ?? process.env.CENTRE_RUNTIME_EXAM_ID;
  const authToken = getArg("--centre-token") ?? process.env.CENTRE_RUNTIME_AUTH_TOKEN;
  const port = Number(getArg("--port") ?? "4100");
  const host = getArg("--host") ?? "127.0.0.1";
  const statePathArg = getArg("--state");

  const operatorToken = process.env.CENTRE_RUNTIME_OPERATOR_TOKEN;
  const centreKeyFile = process.env.CENTRE_RUNTIME_PRIVATE_KEY_FILE;
  const packageKeyFile = process.env.CENTRE_RUNTIME_PACKAGE_PUBLIC_KEY_FILE;
  if (!operatorToken || operatorToken.length < 32 || !centreKeyFile || !packageKeyFile) {
    throw new Error("Configure the local operator token, centre private key file and pinned package signing public key file");
  }

  const packageSigningPublicKeyPem = fs.readFileSync(packageKeyFile, "utf8");
  const request = centralUrl && authToken ? createCentreCentralClient(centralUrl, authToken) : undefined;
  const expectedCentreCode = getArg("--centre-code") ?? process.env.CENTRE_RUNTIME_CENTRE_CODE;
  if (request && (!expectedCentreCode || !examId)) {
    throw new Error("Automatic operation requires the configured centre code and exam ID");
  }
  const bundlePath = bundlePathArg ?? (expectedCentreCode && examId
    ? path.join("data", "centre-runtime", expectedCentreCode, `${examId}.bundle.json`)
    : undefined);
  const fetchBundle = () => loadOrFetchCentreBundle({
    bundlePath,
    centralUrl,
    examId,
    authToken,
    expectedCentreCode,
    packageSigningPublicKeyPem,
    maxRetries: request ? 1 : undefined,
  });

  async function stageBundle() {
    for (;;) {
      try {
        return await fetchBundle();
      } catch (error) {
        if (!request || (bundlePath && fs.existsSync(bundlePath))) throw error;
        console.error("Waiting for encrypted bundle:", error instanceof Error ? error.message : "download failed");
        await new Promise((resolve) => setTimeout(resolve, 5_000));
      }
    }
  }

  const { bundle, resumedFromDisk } = await stageBundle();
  console.log(
    resumedFromDisk
      ? `Resumed verified encrypted bundle from disk (${bundle.centre.code})`
      : `Downloaded, verified, and persisted encrypted bundle from central server (${bundle.centre.code})`
  );

  const defaultState = path.join(
    process.cwd(),
    "data",
    "centre-runtime",
    bundle.centre.code,
    `${bundle.exam.id}.runtime.json`
  );

  const styleSource = {
    base: process.cwd(),
    pattern: "{app/globals.css,components/{terminal,questions,ui}/**/*.{ts,tsx}}",
    negated: false,
  };
  const stylesheet = await compile(fs.readFileSync("app/globals.css", "utf8"), { base: process.cwd(), onDependency() {} });
  const candidates = new Scanner({ sources: [styleSource] }).scan();
  const browserBuild = await build({
    entryPoints: ["scripts/centre-terminal-client.tsx"],
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  });

  const engine = new LocalCentreRuntimeEngine({
    bundle,
    packageSigningPublicKeyPem: fs.readFileSync(packageKeyFile, "utf8"),
    stateFilePath: statePathArg ?? defaultState,
  });

  const tlsCertFile = process.env.CENTRE_RUNTIME_TLS_CERT_FILE;
  const tlsKeyFile = process.env.CENTRE_RUNTIME_TLS_KEY_FILE;
  const tls = tlsCertFile && tlsKeyFile
    ? { cert: fs.readFileSync(tlsCertFile), key: fs.readFileSync(tlsKeyFile) }
    : undefined;
  if (!tls && host !== "127.0.0.1" && host !== "::1") {
    throw new Error("A LAN listener requires a trusted TLS certificate and key");
  }
  const centrePrivateKeyPem = fs.readFileSync(centreKeyFile, "utf8");
  engine.recoverReleasedPaper(centrePrivateKeyPem);
  const server = createLocalCentreHttpServer(engine, {
    operatorToken,
    centrePrivateKeyPem,
    tls,
    terminalAssets: {
      script: Buffer.from(browserBuild.outputFiles[0].contents),
      stylesheet: Buffer.from(stylesheet.build(candidates)),
    },
  });
  const deadlineSweep = setInterval(() => {
    try {
      engine.finalizeExpiredAttempts();
    } catch (error) {
      console.error("Centre deadline sweep could not complete:", error instanceof Error ? error.message : "unknown error");
    }
  }, 5_000);
  deadlineSweep.unref();
  server.on("close", () => clearInterval(deadlineSweep));
  if (request) {
    const tick = createCentreSyncTick({
      engine,
      request,
      centrePrivateKeyPem,
      centreId: bundle.centre.id,
      examId: bundle.exam.id,
      releaseTimeIso: bundle.exam.releaseTimeIso,
      packageId: bundle.encryptedPackage.id,
    });
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        await tick();
      } catch (error) {
        console.error("Centre central operation will retry:", error instanceof Error ? error.message : "request failed");
      } finally {
        if (!stopped) timer = setTimeout(poll, 5_000);
      }
    }
    server.once("listening", () => void poll());
    server.once("close", () => {
      stopped = true;
      clearTimeout(timer);
    });
  }
  server.listen(port, host, () => {
    console.log(
      `GHOST PAPER Centre Local LAN Runtime running for ${bundle.centre.code} (${bundle.centre.name}) on ${tls ? "https" : "http"}://${host}:${port}`
    );
    console.log(`Exam: ${bundle.exam.name} (${bundle.exam.id}) | Workstations: ${bundle.workstations.length}`);
  });
}

main().catch((err) => {
  console.error("Failed to start centre local server:", err);
  process.exit(1);
});
