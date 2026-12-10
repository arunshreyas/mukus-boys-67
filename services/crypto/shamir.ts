import crypto from "node:crypto";

export interface ShamirShare {
  index: number; // 1..255
  valueHex: string;
}

const GF256_EXP = new Uint8Array(512);
const GF256_LOG = new Uint8Array(256);

(function initGf256Tables() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF256_EXP[i] = x;
    GF256_EXP[i + 255] = x;
    GF256_LOG[x] = i;
    // Multiply by generator 0x03 in GF(2^8) with polynomial 0x11b
    const x2 = (x << 1) ^ (x & 0x80 ? 0x1b : 0);
    x = (x2 ^ x) & 0xff;
  }
  GF256_LOG[0] = 0;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF256_EXP[GF256_LOG[a] + GF256_LOG[b]];
}

function gfDiv(a: number, b: number): number {
  if (b === 0) throw new Error("Division by zero in GF(256)");
  if (a === 0) return 0;
  return GF256_EXP[(GF256_LOG[a] - GF256_LOG[b] + 255) % 255];
}

function evalPoly(coeffs: Uint8Array, x: number): number {
  let acc = 0;
  for (let i = coeffs.length - 1; i >= 0; i--) {
    acc = gfMul(acc, x) ^ coeffs[i];
  }
  return acc;
}

/**
 * Splits a secret buffer into `totalShares` shares with threshold `threshold`
 * over GF(256). Any `threshold` distinct shares reconstruct the secret; fewer
 * than `threshold` shares reveal zero information about the secret.
 */
export function splitSecret(
  secret: Buffer,
  totalShares = 5,
  threshold = 3
): ShamirShare[] {
  if (threshold < 2 || threshold > totalShares || totalShares > 255) {
    throw new Error(
      `Invalid Shamir parameters: threshold=${threshold}, totalShares=${totalShares}`
    );
  }
  if (secret.length === 0) {
    throw new Error("Secret must not be empty");
  }

  const sharesBufs = Array.from({ length: totalShares }, () =>
    Buffer.alloc(secret.length)
  );

  for (let byteIdx = 0; byteIdx < secret.length; byteIdx++) {
    const coeffs = new Uint8Array(threshold);
    coeffs[0] = secret[byteIdx];
    const rand = crypto.randomBytes(threshold - 1);
    for (let c = 1; c < threshold; c++) {
      coeffs[c] = rand[c - 1];
    }
    for (let s = 0; s < totalShares; s++) {
      sharesBufs[s][byteIdx] = evalPoly(coeffs, s + 1);
    }
  }

  return sharesBufs.map((buf, i) => ({
    index: i + 1,
    valueHex: buf.toString("hex"),
  }));
}

/**
 * Reconstructs the secret from `>= threshold` distinct Shamir shares using
 * Lagrange interpolation at x = 0 in GF(256).
 */
export function combineShares(shares: ShamirShare[]): Buffer {
  if (shares.length < 2) {
    throw new Error("At least 2 shares are required for reconstruction");
  }
  const seenIndices = new Set<number>();
  const buffers = shares.map((s) => {
    if (s.index < 1 || s.index > 255) {
      throw new Error(`Invalid share index: ${s.index}`);
    }
    if (seenIndices.has(s.index)) {
      throw new Error(`Duplicate share index: ${s.index}`);
    }
    seenIndices.add(s.index);
    return Buffer.from(s.valueHex, "hex");
  });

  const secretLen = buffers[0].length;
  if (buffers.some((b) => b.length !== secretLen)) {
    throw new Error("All shares must have identical byte length");
  }

  const out = Buffer.alloc(secretLen);
  for (let byteIdx = 0; byteIdx < secretLen; byteIdx++) {
    let value = 0;
    for (let i = 0; i < shares.length; i++) {
      const xi = shares[i].index;
      const yi = buffers[i][byteIdx];
      let lagrange = 1;
      for (let j = 0; j < shares.length; j++) {
        if (i === j) continue;
        const xj = shares[j].index;
        // Basis L_i(0) = prod_{j != i} (0 - x_j) / (x_i - x_j) = prod x_j / (x_i ^ x_j)
        lagrange = gfMul(lagrange, gfDiv(xj, xi ^ xj));
      }
      value ^= gfMul(yi, lagrange);
    }
    out[byteIdx] = value;
  }
  return out;
}
