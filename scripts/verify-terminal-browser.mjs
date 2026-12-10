import { strict as check } from "node:assert";
import { spawn, execFile } from "node:child_process";
import { once } from "node:events";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const directory = mkdtempSync(join(tmpdir(), "centre-browser-"));
const file = (name, data) => {
  const filename = join(directory, name);
  writeFileSync(filename, data, { mode: 0o600 });
  return filename;
};
const bundle = file("bundle.json", JSON.stringify({
  bundleVersion: "gp-centre-bundle-v1", exam: { id: "browser-demo", name: "Browser smoke test" },
  centre: { id: "browser-centre", code: "CTR-001", name: "Synthetic centre" },
  encryptedPackage: {}, workstations: [], candidates: [],
}));
const key = generateKeyPairSync("x25519").privateKey.export({ type: "pkcs8", format: "pem" });
const pin = generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" });
const port = process.env.CENTRE_BROWSER_PORT ?? "4196";
const server = spawn(process.execPath, ["--import", "tsx", "scripts/centre-local-server.ts",
  "--bundle", bundle, "--state", join(directory, "state.json"), "--port", port], {
  env: {
    ...process.env,
    CENTRE_RUNTIME_OPERATOR_TOKEN: randomBytes(32).toString("hex"),
    CENTRE_RUNTIME_PRIVATE_KEY_FILE: file("centre.pem", key),
    CENTRE_RUNTIME_PACKAGE_PUBLIC_KEY_FILE: file("package.pub", pin),
  },
  stdio: ["ignore", "pipe", "inherit"],
});
try {
  const ready = new Promise((resolve) => {
    server.stdout.on("data", (data) => {
      const origin = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
      if (origin) resolve(origin[0]);
    });
  });
  const origin = await Promise.race([ready, once(server, "exit").then(() => { throw new Error("Runtime exited"); })]);
  const run = promisify(execFile);
  const chrome = process.env.CHROME_BIN ?? "chromium";
  const args = ["--headless=new", "--disable-background-networking", "--disable-extensions", "--no-first-run",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--virtual-time-budget=3000", "--dump-dom"];
  for (const [page, expected] of [
    ["terminal", /Workstation setup/],
    ["operator", /Centre operator console/],
  ]) {
    const url = `${origin}/${page}`;
    const { stdout, stderr } = await run(chrome, [...args, `--user-data-dir=${join(directory, page)}`, url], { timeout: 20000 });
    check.match(stdout, expected, `Chromium did not render ${page}. ${stderr.slice(-500)}`);
  }
  console.log("Chromium rendered the standalone LAN terminal and operator console with external DNS disabled.");
} finally {
  if (server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
  rmSync(directory, { recursive: true, force: true });
}
