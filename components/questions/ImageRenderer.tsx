"use client";

import React from "react";
import type { ImageContentBlock } from "@/services/ingestion/types";

interface ImageRendererProps {
  block: ImageContentBlock;
  /** Optional offline asset map (asset://sha256 -> blob/data URL) for offline centre bundles */
  offlineAssetMap?: Record<string, string>;
  className?: string;
}

/**
 * Renders managed local or offline-bundled images.
 * Rejects unverified external http(s) URLs in offline/exam mode so broken remote links never render.
 */
export function ImageRenderer({
  block,
  offlineAssetMap,
  className = "",
}: ImageRendererProps) {
  const resolvedSrc =
    offlineAssetMap?.[block.src] ??
    (block.src.startsWith("asset://")
      ? `/api/v1/assets/${block.src.slice("asset://".length)}`
      : block.src.startsWith("data:image/") || block.src.startsWith("blob:")
        ? block.src
        : null);

  if (!resolvedSrc) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-300 ${className}`}
      >
        Image unavailable offline
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolvedSrc}
      alt={block.alt ?? "Examination diagram"}
      width={block.width}
      height={block.height}
      className={`my-2 max-w-full rounded border border-slate-700/60 bg-white/95 p-1 object-contain print:border-slate-300 ${className}`}
    />
  );
}
