"use client";

import React from "react";
import { ImageRenderer } from "@/components/questions/ImageRenderer";
import { MathRenderer } from "@/components/questions/MathRenderer";
import type { ContentBlock } from "@/services/ingestion/types";

interface ContentRendererProps {
  blocks: ContentBlock[];
  offlineAssetMap?: Record<string, string>;
  className?: string;
}

/**
 * Renders an ordered sequence of normalised, sanitised ContentBlocks
 * (TEXT, HTML, MATHML, IMAGE) while preserving source order and mathematical meaning.
 */
export function ContentRenderer({
  blocks,
  offlineAssetMap,
  className = "",
}: ContentRendererProps) {
  return (
    <div className={`space-y-1.5 leading-relaxed ${className}`}>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case "TEXT":
            return (
              <span key={idx} className="whitespace-pre-line">
                {block.text}{" "}
              </span>
            );
          case "HTML":
            return (
              <span
                key={idx}
                className="inline [&_p]:mb-1.5 [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-slate-600 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-slate-600 [&_th]:px-2 [&_th]:py-1 print:[&_td]:border-slate-400 print:[&_th]:border-slate-400"
                dangerouslySetInnerHTML={{ __html: block.html }}
              />
            );
          case "MATHML":
            return <MathRenderer key={idx} mathml={block.mathml} className="mx-0.5" />;
          case "IMAGE":
            return (
              <ImageRenderer
                key={idx}
                block={block}
                offlineAssetMap={offlineAssetMap}
              />
            );
        }
      })}
    </div>
  );
}
