import { spawn } from "node:child_process";

const examId = process.argv[2];
if (!examId || !/^[a-zA-Z0-9_-]+$/.test(examId)) {
  console.error("Usage: npm run centres:demo -- EXAM_ID");
  process.exit(1);
}

const centres = [
  { code: "CTR-001", port: 4200 },
  { code: "CTR-002", port: 4201 },
];

const children = centres.map(({ code, port }) => spawn(process.execPath, [
  `--env-file=data/centre-runtime/demo/${code}.env`,
  "--import", "tsx", "scripts/centre-local-server.ts",
  "--central-url", "http://127.0.0.1:3000",
  "--exam-id", examId,
  "--port", String(port),
], { stdio: "inherit" }));

function stop() {
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
children.forEach((child) => {
  child.once("error", (error) => {
    console.error("Could not start a centre runtime:", error.message);
    process.exitCode = 1;
    stop();
  });
  child.once("exit", (code) => {
    if (code) {
      process.exitCode = code;
      stop();
    }
  });
});
