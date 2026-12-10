import assert from "node:assert/strict";
import test from "node:test";
import {
  ALLOWED_SESSION_EVENTS,
  computeAuthoritativeDeadline,
} from "@/services/attempts/attempt-engine";
import { scoreAnswersDeterministic } from "@/services/evaluation/evaluator";
import { parsePhysicalResultCsv } from "@/services/evaluation/physical-results";

test("computeAuthoritativeDeadline caps individual duration at examEndTime", () => {
  const startedAt = new Date("2026-12-20T10:30:00.000Z");
  const examEndTime = new Date("2026-12-20T12:00:00.000Z");
  const capped = computeAuthoritativeDeadline({
    startedAt,
    durationMinutes: 180,
    examEndTime,
  });
  assert.equal(capped.toISOString(), "2026-12-20T12:00:00.000Z");

  const uncapped = computeAuthoritativeDeadline({
    startedAt: new Date("2026-12-20T08:00:00.000Z"),
    durationMinutes: 180,
    examEndTime,
  });
  assert.equal(uncapped.toISOString(), "2026-12-20T11:00:00.000Z");
});

test("scoreAnswersDeterministic awards +1 for correct, 0 for wrong/unanswered, and aggregates topics", () => {
  const result = scoreAnswersDeterministic([
    { questionId: "q1", topicId: "t1", correctOptionId: "A", selectedOption: "A" },
    { questionId: "q2", topicId: "t1", correctOptionId: "B", selectedOption: "C" },
    { questionId: "q3", topicId: "t2", correctOptionId: "D", selectedOption: null },
    { questionId: "q4", topicId: "t2", correctOptionId: "A", selectedOption: "A" },
  ]);

  assert.equal(result.score, 2);
  assert.equal(result.maxScore, 4);
  assert.equal(result.correctCount, 2);
  assert.equal(result.incorrectCount, 1);
  assert.equal(result.unansweredCount, 1);
  assert.equal(result.percentage, 50);
  assert.equal(result.topicBreakdown.length, 2);
});

test("parsePhysicalResultCsv validates headers, score bounds, and reports invalid rows", () => {
  const csv = [
    "registrationCode,examId,centreCode,score,maxScore,attendanceStatus",
    "DEMO-STU-0001,exam-1,CTR-001,78,90,PRESENT",
    "DEMO-STU-0002,exam-1,CTR-001,95,90,PRESENT",
    "DEMO-STU-0003,exam-1,CTR-001,-1,90,ABSENT",
  ].join("\n");

  const parsed = parsePhysicalResultCsv(csv);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.parseErrors.length, 2);
  assert.equal(parsed.rows[0].registrationCode, "DEMO-STU-0001");
  assert.equal(parsed.rows[0].score, 78);
});

test("ALLOWED_SESSION_EVENTS supports visibility/fullscreen/connection signals only", () => {
  assert.equal(ALLOWED_SESSION_EVENTS.has("VISIBILITY_HIDDEN"), true);
  assert.equal(ALLOWED_SESSION_EVENTS.has("CONNECTION_LOST"), true);
  assert.equal(ALLOWED_SESSION_EVENTS.has("WEBCAM_SNAPSHOT"), false);
});
