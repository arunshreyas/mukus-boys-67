import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";

export const DEFAULT_ALLOWED_IMAGE_HOSTS = new Set(["cdn-question-pool.getmarks.app"]);
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_IMAGE_MIMES = new Map<string, string>([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

export interface FetchedImageAsset {
  sha256: string;
  mimeType: string;
  byteSize: number;
  storagePath: string;
  sourceHost: string;
  sourceUrlHash: string;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    const [a, b] = parts;
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA fc00::/7
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
      return true; // fe80::/10 link-local
    }
    if (normalized.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

export function detectImageMagicMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // GIF: GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return "image/gif";
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export async function validateRemoteImageUrl(
  rawUrl: string,
  allowedHosts: Set<string> = DEFAULT_ALLOWED_IMAGE_HOSTS
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`INVALID_IMAGE_URL:${rawUrl}`);
  }

  if (parsed.protocol !== "https:") {
    throw new Error(`UNSAFE_IMAGE_PROTOCOL:${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new Error("UNSAFE_IMAGE_URL_CREDENTIALS");
  }

  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.has(host)) {
    throw new Error(`UNAPPROVED_IMAGE_HOST:${host}`);
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(`SSRF_BLOCKED_PRIVATE_IP:${host}`);
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true });
  if (resolved.length === 0) {
    throw new Error(`DNS_RESOLUTION_FAILED:${host}`);
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error(`SSRF_BLOCKED_PRIVATE_IP:${entry.address}`);
    }
  }

  return parsed;
}

export async function fetchAndStoreManagedImage(
  rawUrl: string,
  assetsDir = path.join(process.cwd(), "data", "assets", "images"),
  allowedHosts: Set<string> = DEFAULT_ALLOWED_IMAGE_HOSTS
): Promise<FetchedImageAsset> {
  const url = await validateRemoteImageUrl(rawUrl, allowedHosts);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: "GET",
      redirect: "error", // Never follow unapproved redirects
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Error(`IMAGE_HTTP_ERROR:${response.status}`);
  }

  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
    throw new Error(`UNSUPPORTED_IMAGE_CONTENT_TYPE:${contentType}`);
  }

  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (contentLength > MAX_IMAGE_BYTES) {
    throw new Error(`IMAGE_TOO_LARGE:${contentLength}`);
  }

  const arrayBuf = await response.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(`IMAGE_SIZE_OUT_OF_RANGE:${buf.byteLength}`);
  }

  const magicMime = detectImageMagicMime(buf);
  if (!magicMime || !ALLOWED_IMAGE_MIMES.has(magicMime)) {
    throw new Error("IMAGE_MAGIC_BYTES_INVALID");
  }

  const ext = ALLOWED_IMAGE_MIMES.get(magicMime)!;
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  const sourceUrlHash = crypto.createHash("sha256").update(rawUrl).digest("hex");

  await fs.mkdir(assetsDir, { recursive: true });
  const filePath = path.join(assetsDir, `${sha256}.${ext}`);
  await fs.writeFile(filePath, buf);

  return {
    sha256,
    mimeType: magicMime,
    byteSize: buf.byteLength,
    storagePath: path.relative(process.cwd(), filePath),
    sourceHost: url.hostname.toLowerCase(),
    sourceUrlHash,
  };
}
