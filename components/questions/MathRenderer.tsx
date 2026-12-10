"use client";

import React from "react";

interface MathRendererProps {
  mathml: string;
  className?: string;
}

/**
 * Renders pre-sanitised MathML natively using browser MathML support
 * (Chromium, Firefox, Safari all support MathML Core) with accessible semantics
 * and zero runtime network dependencies for offline centres.
 */
export function MathRenderer({ mathml, className = "" }: MathRendererProps) {
  return (
    <span
      className={`inline-block align-middle font-serif leading-normal [&>math]:inline [&>math]:text-inherit ${className}`}
      aria-label="Mathematical expression"
      dangerouslySetInnerHTML={{ __html: mathml }}
    />
  );
}
