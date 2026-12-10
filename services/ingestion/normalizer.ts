import * as hePkg from "he";
import sanitizeHtml from "sanitize-html";
import type { ContentBlock, ContentBlockType } from "@/services/ingestion/types";

const he = (hePkg as unknown as { default?: typeof hePkg }).default ?? hePkg;

const ALLOWED_HTML_TAGS = [
  "p",
  "br",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "sub",
  "sup",
  "ul",
  "ol",
  "li",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "span",
];

const ALLOWED_MATHML_TAGS = [
  "math",
  "mi",
  "mn",
  "mo",
  "ms",
  "mtext",
  "mrow",
  "mfrac",
  "msqrt",
  "mroot",
  "msup",
  "msub",
  "msubsup",
  "munder",
  "mover",
  "munderover",
  "mfenced",
  "mtable",
  "mtr",
  "mtd",
  "mspace",
  "mstyle",
];

const ALL_ALLOWED_TAGS = [...ALLOWED_HTML_TAGS, ...ALLOWED_MATHML_TAGS];

const DANGEROUS_PATTERNS = [
  /<script\b/i,
  /<iframe\b/i,
  /<object\b/i,
  /<embed\b/i,
  /\bon[a-z]+\s*=/i,
  /javascript:/i,
  /vbscript:/i,
  /data:text\/html/i,
];

export function hasUnsafeHtmlConstructs(raw: string): boolean {
  return DANGEROUS_PATTERNS.some((re) => re.test(raw));
}

export function sanitizeHtmlFragment(rawHtml: string): string {
  return sanitizeHtml(rawHtml, {
    allowedTags: ALLOWED_HTML_TAGS,
    allowedAttributes: {
      table: ["border"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
      span: ["class"],
    },
    allowedSchemes: ["https"],
    disallowedTagsMode: "discard",
  }).trim();
}

export function sanitizeMathMlFragment(rawMathMl: string): string {
  return sanitizeHtml(rawMathMl, {
    allowedTags: ALL_ALLOWED_TAGS,
    allowedAttributes: {
      math: ["xmlns", "display"],
      mi: ["mathvariant"],
      mo: ["fence", "separator", "stretchy", "form"],
      mfrac: ["linethickness"],
      mfenced: ["open", "close", "separators"],
      mspace: ["width", "height", "depth"],
      mstyle: ["mathvariant", "mathsize"],
      mtd: ["columnspan", "rowspan"],
    },
    allowedSchemes: [],
    parser: {
      lowerCaseTags: true,
      lowerCaseAttributeNames: true,
    },
  }).trim();
}

/**
 * Checks basic MathML structural balance (matching <math>...</math> and no unclosed tags).
 */
export function isBalancedMathMl(mathml: string): boolean {
  const openCount = (mathml.match(/<math\b/gi) ?? []).length;
  const closeCount = (mathml.match(/<\/math>/gi) ?? []).length;
  if (openCount === 0 || openCount !== closeCount) return false;

  // Verify inner tags are balanced (excluding self-closing tags like <mspace/>)
  const tagTokens = [...mathml.matchAll(/<\/?([a-z][a-z0-9]*)\b[^>]*?(\/?)>/gi)];
  const stack: string[] = [];
  for (const tok of tagTokens) {
    const isClose = tok[0].startsWith("</");
    const isSelfClosing = tok[2] === "/";
    const tag = tok[1].toLowerCase();
    if (isSelfClosing) continue;
    if (!isClose) {
      stack.push(tag);
    } else {
      const top = stack.pop();
      if (top !== tag) return false;
    }
  }
  return stack.length === 0;
}

function decodeTextPreservingMeaning(raw: string): string {
  // Decode HTML entities, normalize non-breaking spaces to regular space, preserve newlines
  return he
    .decode(raw)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function extractAttribute(tag: string, attrName: string): string | undefined {
  const doubleQuoted = tag.match(new RegExp(`${attrName}\\s*=\\s*"([^"]*)"`, "i"));
  if (doubleQuoted) return doubleQuoted[1];
  const singleQuoted = tag.match(new RegExp(`${attrName}\\s*=\\s*'([^']*)'`, "i"));
  if (singleQuoted) return singleQuoted[1];
  return undefined;
}

/**
 * Splits mixed raw content (plain text, HTML, MathML, <img>) into ordered,
 * sanitised ContentBlock[] without flattening MathML or losing order.
 */
export function normalizeContentToBlocks(raw: string): ContentBlock[] {
  if (!raw || !raw.trim()) return [];

  const blocks: ContentBlock[] = [];
  // Tokenize top-level <math>...</math> and <img ...> elements in source order
  const tokenRegex = /(<math\b[\s\S]*?<\/math>|<img\b[^>]*\/?>)/gi;
  let lastIndex = 0;

  for (const match of raw.matchAll(tokenRegex)) {
    const matchIndex = match.index ?? 0;
    if (matchIndex > lastIndex) {
      const segment = raw.slice(lastIndex, matchIndex);
      pushHtmlOrTextBlocks(segment, blocks);
    }

    const token = match[0];
    if (/^<math\b/i.test(token)) {
      const sanitizedMath = sanitizeMathMlFragment(token);
      if (sanitizedMath) {
        blocks.push({ type: "MATHML", mathml: sanitizedMath });
      }
    } else if (/^<img\b/i.test(token)) {
      const src = extractAttribute(token, "src")?.trim() ?? "";
      const alt = extractAttribute(token, "alt")?.trim();
      const widthMatch = token.match(/width:\s*(\d+)px/i);
      const heightMatch = token.match(/height:\s*(\d+)px/i);
      blocks.push({
        type: "IMAGE",
        src,
        originalUrl: src,
        ...(alt ? { alt } : {}),
        ...(widthMatch ? { width: Number(widthMatch[1]) } : {}),
        ...(heightMatch ? { height: Number(heightMatch[1]) } : {}),
      });
    }

    lastIndex = matchIndex + token.length;
  }

  if (lastIndex < raw.length) {
    pushHtmlOrTextBlocks(raw.slice(lastIndex), blocks);
  }

  return blocks;
}

function pushHtmlOrTextBlocks(segment: string, blocks: ContentBlock[]): void {
  const trimmed = segment.trim();
  if (!trimmed) return;

  // Check if segment contains HTML tags
  if (/<[a-z][a-z0-9]*\b[^>]*>/i.test(trimmed)) {
    const sanitized = sanitizeHtmlFragment(trimmed);
    if (!sanitized) return;

    // If after sanitising it only has <p> / <br> and no rich formatting/tables/sub/sup/lists,
    // keep as HTML if it has structural tags or convert simple <br>/<p> breaks cleanly?
    // Wait: keeping rich HTML as HTML block preserves exact formatting, tables, sup/sub, lists!
    // If sanitizing stripped all tags, fall back to TEXT.
    if (/<[a-z][a-z0-9]*\b[^>]*>/i.test(sanitized)) {
      blocks.push({ type: "HTML", html: sanitized });
    } else {
      const text = decodeTextPreservingMeaning(sanitized);
      if (text) blocks.push({ type: "TEXT", text });
    }
    return;
  }

  const text = decodeTextPreservingMeaning(trimmed);
  if (text) {
    // Merge adjacent TEXT blocks
    const prev = blocks[blocks.length - 1];
    if (prev && prev.type === "TEXT") {
      prev.text = `${prev.text} ${text}`.trim();
    } else {
      blocks.push({ type: "TEXT", text });
    }
  }
}

export function collectContentFormats(
  questionBlocks: ContentBlock[],
  optionBlocksList: ContentBlock[][]
): ContentBlockType[] {
  const set = new Set<ContentBlockType>();
  for (const b of questionBlocks) set.add(b.type);
  for (const opts of optionBlocksList) {
    for (const b of opts) set.add(b.type);
  }
  return [...set];
}
