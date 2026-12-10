import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { resolveSourceAdapter } from "@/services/ingestion/adapters";
import { JeeMainPyqAdapter } from "@/services/ingestion/adapters/jee-main-adapter";

test("resolveSourceAdapter selects jee-main adapter for jee-main-pyq directory", async () => {
  const jeeDir = path.join(process.cwd(), "data", "source", "jee-main-pyq");
  const adapter = await resolveSourceAdapter(jeeDir, "auto");
  assert.equal(adapter.id, "jee-main");
});

test("JeeMainPyqAdapter parses escaped JSON, object options, and flags open-ended items as unsupported", async () => {
  const jeeDir = path.join(process.cwd(), "data", "source", "jee-main-pyq");
  const adapter = new JeeMainPyqAdapter();
  const records = await adapter.loadFromPath(jeeDir);

  assert.equal(records.length, 21);

  const mcqsWithSubject = records.filter(
    (r) => r.questionType === "SINGLE_CHOICE_MCQ" && r.subject.length > 0
  );
  assert.equal(mcqsWithSubject.length, 10);
  assert.equal(mcqsWithSubject[0].examYear, 2016);
  assert.equal(mcqsWithSubject[0].options.length, 4);
  assert.equal(mcqsWithSubject[0].options.filter((o) => o.isCorrect).length, 1);

  const openEnded = records.filter((r) => r.questionType === "OPEN_ENDED_OR_NUMERICAL");
  assert.equal(openEnded.length, 5);
});
