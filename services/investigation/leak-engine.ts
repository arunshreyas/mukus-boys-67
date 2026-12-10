import crypto from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { recordAuditEvent } from "@/lib/audit/audit-log";
import { decryptQuestionContent } from "@/services/crypto/question-cipher";
import type { ContentBlock, EncryptedEnvelope } from "@/services/ingestion/types";

export class LeakError extends Error {
  readonly status: 404 | 409 | 422;
  readonly code: string;

  constructor(status: 404 | 409 | 422, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function normalizeLeakText(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function tokenizeNormalized(norm: string): Set<string> {
  const tokens = norm.match(/[a-z0-9+\-*/=<>^]+/g) ?? [];
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function blocksToPlain(blocks: ContentBlock[]): string {
  return blocks
    .map((b) => {
      if (b.type === "TEXT") return b.text;
      if (b.type === "HTML") return b.html.replace(/<[^>]+>/g, " ");
      if (b.type === "MATHML") return b.mathml.replace(/<[^>]+>/g, " ");
      return b.alt ?? "";
    })
    .join(" ");
}

/**
 * Investigates suspected leaked items against an exam's frozen papers & setters.
 * Evaluates single-paper, bounded multi-paper (up to 3 papers), setter-origin,
 * and decoy/fabricated hypotheses without presenting heuristic scores as probabilities of guilt.
 */
export async function runLeakInvestigation(params: {
  examId: string;
  submittedBy: string;
  items: string[];
  requestId?: string;
}) {
  const requestId = params.requestId ?? crypto.randomUUID();
  const exam = await prisma.exam.findUnique({
    where: { id: params.examId },
    select: { id: true, name: true },
  });
  if (!exam) {
    throw new LeakError(404, "EXAM_NOT_FOUND", "Examination not found");
  }

  const dedupedRaw: string[] = [];
  const seenNorm = new Set<string>();
  for (const raw of params.items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const norm = normalizeLeakText(trimmed);
    if (!seenNorm.has(norm)) {
      seenNorm.add(norm);
      dedupedRaw.push(trimmed);
    }
  }

  if (dedupedRaw.length === 0) {
    throw new LeakError(422, "EMPTY_EVIDENCE", "At least one non-empty leaked item is required");
  }

  const evidenceHash = crypto
    .createHash("sha256")
    .update(dedupedRaw.join("\n---\n"), "utf8")
    .digest("hex");

  const papers = await prisma.paper.findMany({
    where: { examId: exam.id },
    select: { id: true, centreId: true, centre: { select: { code: true } } },
  });

  const pqs = await prisma.paperQuestion.findMany({
    where: { paperId: { in: papers.map((p) => p.id) } },
    select: { paperId: true, questionId: true },
  });

  const paperSetByQ = new Map<string, Set<string>>();
  for (const pq of pqs) {
    const set = paperSetByQ.get(pq.questionId) ?? new Set<string>();
    set.add(pq.paperId);
    paperSetByQ.set(pq.questionId, set);
  }

  const uniqueQIds = Array.from(paperSetByQ.keys());
  const questions = uniqueQIds.length
    ? await prisma.question.findMany({
        where: { id: { in: uniqueQIds } },
        select: {
          id: true,
          setterId: true,
          version: true,
          contentFingerprint: true,
          encryptedContent: true,
        },
      })
    : [];

  let decryptionFailures = 0;
  const index: Array<{
    questionId: string;
    setterId: string;
    normText: string;
    tokens: Set<string>;
    papers: Set<string>;
  }> = [];

  for (const q of questions) {
    try {
      const decrypted = decryptQuestionContent(
        q.encryptedContent as unknown as EncryptedEnvelope,
        q.contentFingerprint,
        q.version
      );
      const plain = normalizeLeakText(blocksToPlain(decrypted.blocks));
      index.push({
        questionId: q.id,
        setterId: q.setterId,
        normText: plain,
        tokens: tokenizeNormalized(plain),
        papers: paperSetByQ.get(q.id) ?? new Set<string>(),
      });
    } catch {
      decryptionFailures++;
    }
  }

  if (questions.length > 0 && index.length === 0) {
    throw new LeakError(
      409,
      "QUESTION_KEY_MISMATCH",
      `Unable to decrypt ${decryptionFailures} examination questions with the active QUESTION_ENCRYPTION_KEY.`
    );
  }

  let matchedCount = 0;
  let unmatchedCount = 0;

  const evidenceRows: Array<{
    itemIndex: number;
    rawText: string;
    normalizedText: string;
    fingerprint: string;
  }> = [];
  const matchRows: Array<{
    evidenceIndex: number;
    questionId: string | null;
    matchType: string;
    similarity: number;
    isAmbiguous: boolean;
  }> = [];

  const matchedQuestionIds: string[] = [];

  for (let idx = 0; idx < dedupedRaw.length; idx++) {
    const rawText = dedupedRaw[idx];
    const normalizedText = normalizeLeakText(rawText);
    const fingerprint = crypto
      .createHash("sha256")
      .update(normalizedText, "utf8")
      .digest("hex");

    evidenceRows.push({ itemIndex: idx, rawText, normalizedText, fingerprint });

    const evTokens = tokenizeNormalized(normalizedText);
    let best: { questionId: string; sim: number; type: string } | null = null;
    let runnerUpSim = 0;

    for (const candidate of index) {
      if (candidate.normText === normalizedText) {
        best = { questionId: candidate.questionId, sim: 1, type: "EXACT" };
        break;
      }
      const sim = jaccardSimilarity(evTokens, candidate.tokens);
      if (!best || sim > best.sim) {
        runnerUpSim = best ? best.sim : 0;
        best = { questionId: candidate.questionId, sim, type: "TOKEN_SIMILARITY" };
      } else if (sim > runnerUpSim) {
        runnerUpSim = sim;
      }
    }

    if (best && best.sim >= 0.45) {
      matchedCount++;
      matchedQuestionIds.push(best.questionId);
      matchRows.push({
        evidenceIndex: idx,
        questionId: best.questionId,
        matchType: best.type,
        similarity: Number(best.sim.toFixed(4)),
        isAmbiguous: best.type !== "EXACT" && best.sim - runnerUpSim < 0.1,
      });
    } else {
      unmatchedCount++;
      matchRows.push({
        evidenceIndex: idx,
        questionId: null,
        matchType: "UNMATCHED_OR_DECOY",
        similarity: best ? Number(best.sim.toFixed(4)) : 0,
        isAmbiguous: false,
      });
    }
  }

  // Score paper coverage (single-paper & greedy up-to-3-paper hypothesis)
  const paperCoverage = new Map<string, Set<string>>();
  const setterCoverage = new Map<string, Set<string>>();
  const qById = new Map(index.map((i) => [i.questionId, i]));

  for (const qid of matchedQuestionIds) {
    const entry = qById.get(qid);
    if (!entry) continue;
    const sSet = setterCoverage.get(entry.setterId) ?? new Set<string>();
    sSet.add(qid);
    setterCoverage.set(entry.setterId, sSet);
    for (const pid of entry.papers) {
      const pSet = paperCoverage.get(pid) ?? new Set<string>();
      pSet.add(qid);
      paperCoverage.set(pid, pSet);
    }
  }

  const hypotheses: Array<{
    candidateType: string;
    candidateIds: string[];
    coverageCount: number;
    heuristicScore: number;
    limitations: string;
    rank: number;
  }> = [];

  const sortedPapers = Array.from(paperCoverage.entries()).sort(
    (a, b) => b[1].size - a[1].size
  );

  if (sortedPapers[0]) {
    hypotheses.push({
      candidateType: "SINGLE_PAPER",
      candidateIds: [sortedPapers[0][0]],
      coverageCount: sortedPapers[0][1].size,
      heuristicScore:
        dedupedRaw.length > 0
          ? Number((sortedPapers[0][1].size / dedupedRaw.length).toFixed(4))
          : 0,
      limitations:
        "Heuristic overlap score only; common questions across 500 papers can inflate single-paper coverage.",
      rank: 1,
    });
  }

  // Greedy set cover up to 3 papers
  const uncovered = new Set(matchedQuestionIds);
  const pickedPapers: string[] = [];
  for (let step = 0; step < 3 && uncovered.size > 0; step++) {
    let bestPid: string | null = null;
    let bestGain = 0;
    for (const [pid, qset] of paperCoverage.entries()) {
      if (pickedPapers.includes(pid)) continue;
      let gain = 0;
      for (const q of qset) if (uncovered.has(q)) gain++;
      if (gain > bestGain) {
        bestGain = gain;
        bestPid = pid;
      }
    }
    if (!bestPid || bestGain === 0) break;
    pickedPapers.push(bestPid);
    for (const q of paperCoverage.get(bestPid)!) uncovered.delete(q);
  }

  if (pickedPapers.length > 1) {
    const covered = matchedQuestionIds.length - uncovered.size;
    hypotheses.push({
      candidateType: "MIXED_PAPER_UP_TO_3",
      candidateIds: pickedPapers,
      coverageCount: covered,
      heuristicScore:
        dedupedRaw.length > 0
          ? Number((covered / dedupedRaw.length).toFixed(4))
          : 0,
      limitations:
        "Greedy 3-paper set cover; pruned combinations may exist. Does not establish proof of guilt.",
      rank: 2,
    });
  }

  const topSetter = Array.from(setterCoverage.entries()).sort(
    (a, b) => b[1].size - a[1].size
  )[0];
  if (topSetter) {
    hypotheses.push({
      candidateType: "SETTER_ORIGIN",
      candidateIds: [topSetter[0]],
      coverageCount: topSetter[1].size,
      heuristicScore:
        dedupedRaw.length > 0
          ? Number((topSetter[1].size / dedupedRaw.length).toFixed(4))
          : 0,
      limitations:
        "Setter-origin concentration can arise coincidentally in small samples.",
      rank: hypotheses.length + 1,
    });
  }

  const status = matchedCount >= 3 ? "COMPLETED" : "INCONCLUSIVE";

  const leakCase = await prisma.leakCase.create({
    data: {
      examId: exam.id,
      submittedBy: params.submittedBy,
      evidenceHash,
      status,
      evidences: { create: evidenceRows },
      matches: { create: matchRows },
      attributionHypotheses: { create: hypotheses },
      reports: {
        create: {
          matchedCount,
          unmatchedCount,
          decoyCount: unmatchedCount,
          algorithmVersion: "gp-leak-jaccard-v1",
          summaryJson: {
            totalItems: dedupedRaw.length,
            matchedCount,
            unmatchedCount,
            status,
            note: "Heuristic similarity scores reflect text overlap only and are not proof of guilt.",
          },
        },
      },
    },
    include: {
      attributionHypotheses: { orderBy: { rank: "asc" } },
      reports: true,
    },
  });

  await recordAuditEvent({
    requestId,
    actorId: params.submittedBy,
    actorRole: "INVESTIGATOR",
    action: "LEAK_INVESTIGATION_RUN",
    resourceType: "LeakCase",
    resourceId: leakCase.id,
    outcome: "ALLOWED",
    metadata: { examId: exam.id, matchedCount, unmatchedCount },
  });

  return leakCase;
}
