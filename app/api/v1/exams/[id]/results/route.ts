import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/auth-service";
import { handleApiError } from "@/lib/validation/api";
import { startRequestTelemetry } from "@/lib/audit/request-logger";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = crypto.randomUUID();
  const telemetry = startRequestTelemetry(req, requestId);
  const { id: examId } = await context.params;

  try {
    const actor = await requireRole("TRUSTEE");
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      select: {
        id: true,
        name: true,
        status: true,
        deliveryMode: true,
        questionCount: true,
        _count: {
          select: {
            examEnrollments: true,
            examAttempts: true,
            examResults: true,
            physicalResultBatches: true,
            examCandidates: true,
            candidateAttempts: true,
            candidateResults: true,
          },
        },
      },
    });
    if (!exam) {
      await telemetry.log({
        statusCode: 404,
        actorId: actor.id,
        actorRole: actor.role,
        outcome: "DENIED",
        reasonCode: "NOT_FOUND",
        examId,
      });
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Exam not found", requestId } },
        { status: 404 }
      );
    }

    const [results, candidateResults, publications, submittedAttempts, submittedCandidateAttempts, physicalBatches] =
      await Promise.all([
        prisma.examResult.findMany({
          where: { examId },
          orderBy: [{ score: "desc" }, { evaluatedAt: "desc" }],
          take: 100,
          select: {
            id: true,
            score: true,
            maxScore: true,
            correctCount: true,
            incorrectCount: true,
            unansweredCount: true,
            evaluationSource: true,
            publicationStatus: true,
            evaluatedAt: true,
            publishedAt: true,
            student: {
              select: {
                name: true,
                email: true,
                studentProfile: { select: { registrationCode: true } },
              },
            },
          },
        }),
        prisma.candidateResult.findMany({
          where: { examId },
          orderBy: [{ score: "desc" }, { evaluatedAt: "desc" }],
          take: 200,
          select: {
            id: true,
            score: true,
            maxScore: true,
            correctCount: true,
            incorrectCount: true,
            unansweredCount: true,
            percentage: true,
            publicationStatus: true,
            evaluatedAt: true,
            publishedAt: true,
            candidate: {
              select: {
                rollNumber: true,
                fullName: true,
                seatNumber: true,
              },
            },
            centre: { select: { code: true, name: true } },
            attempt: { select: { originChannel: true, syncStatus: true } },
          },
        }),
        prisma.resultPublication.findMany({
          where: { examId },
          orderBy: { version: "desc" },
          take: 10,
        }),
        prisma.examAttempt.count({
          where: {
            examId,
            attemptStatus: { in: ["SUBMITTED", "AUTO_SUBMITTED", "EVALUATED"] },
          },
        }),
        prisma.candidateAttempt.count({
          where: {
            examId,
            attemptStatus: { in: ["SUBMITTED", "AUTO_SUBMITTED", "EVALUATED"] },
          },
        }),
        prisma.physicalResultBatch.findMany({
          where: { examId },
          orderBy: { uploadedAt: "desc" },
          take: 25,
          include: { centre: { select: { code: true, name: true } } },
        }),
      ]);

    const publishedLegacyCount = results.filter((r) => r.publicationStatus === "PUBLISHED").length;
    const publishedCandidateCount = candidateResults.filter(
      (r) => r.publicationStatus === "PUBLISHED"
    ).length;
    const combinedScores = [
      ...results.map((r) => r.score),
      ...candidateResults.map((r) => r.score),
    ];
    const avgScore =
      combinedScores.length > 0
        ? Number((combinedScores.reduce((s, v) => s + v, 0) / combinedScores.length).toFixed(2))
        : null;
    const maxScoreObserved =
      combinedScores.length > 0 ? Math.max(...combinedScores) : null;

    await telemetry.log({
      statusCode: 200,
      actorId: actor.id,
      actorRole: actor.role,
      outcome: "ALLOWED",
      examId,
    });

    return NextResponse.json({
      exam,
      summary: {
        enrolledCount: exam._count.examCandidates + exam._count.examEnrollments,
        registeredCandidatesCount: exam._count.examCandidates,
        submittedAttempts: submittedCandidateAttempts + submittedAttempts,
        totalResults: exam._count.candidateResults + exam._count.examResults,
        publishedCount: publishedCandidateCount + publishedLegacyCount,
        unpublishedCount: Math.max(
          0,
          candidateResults.length + results.length - (publishedCandidateCount + publishedLegacyCount)
        ),
        averageScore: avgScore,
        highestScore: maxScoreObserved,
        latestPublication: publications[0] ?? null,
      },
      candidateResults,
      results,
      publications,
      physicalBatches,
      requestId,
    });
  } catch (err) {
    await telemetry.log({
      statusCode: err && typeof err === "object" && "status" in err ? Number(err.status) : 500,
      outcome: "DENIED",
      reasonCode: err instanceof Error ? err.message : "ERROR",
      examId,
    });
    return handleApiError(err, requestId);
  }
}
