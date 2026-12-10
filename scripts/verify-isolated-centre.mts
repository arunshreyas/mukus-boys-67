import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readdirSync, readFileSync } from "node:fs";
import { encryptQuestionContent, encryptAnswerKey } from "@/services/crypto/question-cipher";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";

async function run() {
  const db = new PGlite();
  for (const entry of readdirSync("prisma/migrations").sort()) {
    if (/^\d/.test(entry)) await db.exec(readFileSync(`prisma/migrations/${entry}/migration.sql`, "utf8"));
  }
  await db.exec(`
    INSERT INTO "User" (id, name, role, status, "isSynthetic", "updatedAt")
    SELECT 'setter-'||n, 'Synthetic setter '||n, 'SETTER', 'ACTIVE', true, now() FROM generate_series(1,40) s(n);
    INSERT INTO "Topic" (id, code, name)
    SELECT 'topic-'||n, 'BIO-'||lpad(n::text,2,'0'), 'Synthetic topic '||n FROM generate_series(1,10) s(n);
  `);
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 12 });
  await server.start();
  try {
    const connection = `postgresql://postgres@${server.getServerConn()}/postgres`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: connection,
      DIRECT_URL: connection,
      NODE_ENV: "test",
      QUESTION_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
      CENTRE_E2E_ISOLATED: "1",
    };
    process.env.QUESTION_ENCRYPTION_KEY = env.QUESTION_ENCRYPTION_KEY;
    await db.exec(`INSERT INTO "ImportBatch" (id, "sourceRepo", "sourceRef", seed, mode, "acceptedCount", status)
      VALUES ('fixture-bank', 'SYNTHETIC_DEMO_ONLY', 'fixture', 'fixture', 'test', 3000, 'COMPLETED')`);
    const questions = Array.from({ length: 3000 }, (_, index) => {
      const fingerprint = `synthetic-fixture-${index}`;
      return {
        id: fingerprint,
        topic: `topic-${index % 10 + 1}`,
        setter: `setter-${(index + Math.floor(index / 40)) % 40 + 1}`,
        difficulty: 0,
        content: encryptQuestionContent({
          blocks: [{ type: "TEXT", text: `Synthetic arithmetic fixture: ${index} plus one.` }],
          options: ["A", "B", "C", "D"].map((id, n) => ({ id, blocks: [{ type: "TEXT", text: String(index + n + 1) }] })),
        }, fingerprint),
        answer: encryptAnswerKey({ correctOptionId: "A" }, fingerprint),
      };
    });
    await db.query(`INSERT INTO "Question" (id, "sourceRepo", "encryptedContent", "encryptedAnswerKey", subject,
      "originalChapter", "originalExam", "topicId", "setterId", difficulty, "difficultyProvenance", "setterProvenance",
      "contentFingerprint", "contentFormats", "importBatchId", "updatedAt")
      SELECT id, 'SYNTHETIC_DEMO_ONLY', content, answer, 'Arithmetic', 'Synthetic fixtures', 'Fixture',
      topic, setter, difficulty, 'SYNTHETIC', 'SYNTHETIC', id, ARRAY['TEXT'], 'fixture-bank', now()
      FROM jsonb_to_recordset($1::jsonb) AS x(id text, topic text, setter text, difficulty float, content jsonb, answer jsonb)`,
      [JSON.stringify(questions)]);
    for (const name of ["provision-users", "centres-simulate", "provision-workstations", "e2e-centre-based-exam"]) {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(process.execPath, ["--import", "tsx", `scripts/${name}.ts`], { env, stdio: "inherit" });
        child.on("error", reject);
        child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`${name} failed (${code})`)));
      });
    }
  } finally {
    await server.stop();
    await db.close();
  }
}

void run().catch((error) => { console.error(error); process.exitCode = 1; });
