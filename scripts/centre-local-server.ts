import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import {
  createLocalCentreHttpServer,
  LocalCentreRuntimeEngine,
  type CentrePreDistributionBundle,
} from "@/services/centre-runtime/local-lan-server";

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

async function main() {
  const bundlePath = getArg("--bundle");
  const port = Number(getArg("--port") ?? "4100");
  const host = getArg("--host") ?? "127.0.0.1";
  const statePathArg = getArg("--state");

  if (!bundlePath || !fs.existsSync(bundlePath)) {
    throw new Error(
      "Usage: npm run centre:local-server -- --bundle <centre-bundle.json> [--port 4100] [--state <runtime.json>]"
    );
  }

  const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8")) as CentrePreDistributionBundle;
  const defaultState = path.join(
    process.cwd(),
    "data",
    "centre-runtime",
    bundle.centre.code,
    `${bundle.exam.id}.runtime.json`
  );

  const operatorToken = process.env.CENTRE_RUNTIME_OPERATOR_TOKEN;
  const centreKeyFile = process.env.CENTRE_RUNTIME_PRIVATE_KEY_FILE;
  const packageKeyFile = process.env.CENTRE_RUNTIME_PACKAGE_PUBLIC_KEY_FILE;
  if (!operatorToken || operatorToken.length < 32 || !centreKeyFile || !packageKeyFile) {
    throw new Error("Configure the local operator token, centre private key file and pinned package signing public key file");
  }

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
