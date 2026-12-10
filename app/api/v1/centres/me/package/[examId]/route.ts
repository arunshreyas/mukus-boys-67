import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { AuthError, requireActiveUser } from "@/lib/auth/auth-service";
import {
  DistributionError,
  getCentrePackageForDownload,
} from "@/services/distribution/distribution-service";

export async function GET(
  _req: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await requireActiveUser();
    if (actor.role !== "CENTRE_OPERATOR" || !actor.centreId) {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Only assigned CENTRE_OPERATOR can download own package", requestId } },
        { status: 403 }
      );
    }

    const { examId } = await context.params;
    const { pkg, distribution } = await getCentrePackageForDownload({
      examId,
      centreId: actor.centreId,
      actorId: actor.id,
      requestId,
    });

    return NextResponse.json({
      package: {
        id: pkg.id,
        examId: pkg.examId,
        centreId: pkg.centreId,
        paperId: pkg.paperId,
        packageVersion: pkg.packageVersion,
        algorithm: pkg.algorithm,
        protocolVersion: pkg.protocolVersion,
        ephemeralPublicKeyPem: pkg.ephemeralPublicKeyPem,
        ivBase64: pkg.ivBase64,
        authTagBase64: pkg.authTagBase64,
        aad: pkg.aad,
        ciphertextBase64: pkg.ciphertextBase64,
        ciphertextSha256: pkg.ciphertextSha256,
        assetHashes: pkg.assetHashesJson,
        manifest: pkg.manifestJson,
        manifestHash: pkg.manifestHash,
        manifestSignature: pkg.manifestSignature,
        signingKeyId: pkg.signingKeyId,
        publicKeyFingerprint: pkg.publicKeyFingerprint,
        commitmentHash: pkg.commitmentHash,
      },
      distribution,
      requestId,
    });
  } catch (error) {
    if (error instanceof AuthError || error instanceof DistributionError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, requestId } },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Failed to download package", requestId } },
      { status: 500 }
    );
  }
}
