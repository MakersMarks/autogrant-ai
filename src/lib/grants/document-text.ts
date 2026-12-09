/**
 * Text handling for grant source documents (official notices, NOFOs, RFPs).
 *
 * These helpers are deliberately dependency-free so the same code runs in the
 * Worker, in tests, and on the client. Reading a grant "in its entirety" means
 * nothing here silently truncates: callers decide when a hard safety cap is
 * reached and must report that in `ReadCoverage`.
 */

export type DocumentSection = {
  heading: string;
  start: number;
  end: number;
  text: string;
};

export type DocumentChunk = {
  index: number;
  start: number;
  end: number;
  headings: string[];
  text: string;
};

export type ReadCoverage = {
  documents: number;
  characters: number;
  sections: number;
  chunks: number;
  aiChunks: number;
  fullyRead: boolean;
  truncatedCharacters: number;
  notes: string[];
};

export const DEFAULT_CHUNK_CHARS = 28_000;
export const DEFAULT_CHUNK_OVERLAP_CHARS = 1_200;

/** Normalize line endings, invisible characters, and whitespace without dropping content. */
export function normalizeDocumentText(raw: string): string {
  return raw
    .replace(/\r\n?/gu, "\n")
    .replace(/\u00a0/gu, " ")
    .replace(/[\u00ad\u200b-\u200d\ufeff]/gu, "")
    .replace(/[ \t]+\n/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .replace(/[ \t]{2,}/gu, " ")
    .trim();
}

function decodeEntities(text: string) {
  return text
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&lt;/giu, "<")
    .replace(/&gt;/giu, ">")
    .replace(/&quot;/giu, '"')
    .replace(/&#(?:39|x27|8217);/giu, "'")
    .replace(/&#(\d+);/gu, (_match: string, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 10)),
    );
}

/** Convert an HTML grant page into readable plain text, keeping headings and lists. */
export function htmlToText(html: string): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/gu, " ")
    .replace(/<(script|style|noscript|svg|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/giu, " ")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/table)\b[^>]*>/giu, "\n")
    .replace(/<li\b[^>]*>/giu, "\n- ")
    .replace(/<h[1-6]\b[^>]*>/giu, "\n\n")
    .replace(/<[^>]+>/gu, " ");
  return normalizeDocumentText(decodeEntities(body));
}

function lineStarts(text: string) {
  const lines: Array<{ value: string; start: number }> = [];
  let offset = 0;
  for (const value of text.split("\n")) {
    lines.push({ value, start: offset });
    offset += value.length + 1;
  }
  return lines;
}

export function looksLikeHeading(value: string) {
  const line = value.trim();
  // Funders write long headings and append the limit to them
  // ("15. ENGAGEMENT WITH INTENDED COMMUNITY … (2,000-character limit)").
  if (line.length < 3 || line.length > 160) return false;
  if (!/[A-Za-z]/.test(line)) return false;
  if (/^(?:page|figure|table)\s+\d+/iu.test(line)) return false;
  // A table-of-contents line ends in dot leaders and a page number. It names a
  // page, not a section, so it must not start one: the real heading appears
  // later in the document with the same wording.
  if (/\.{4,}\s*\d{0,5}\s*$/u.test(line) || /…\s*\d{1,5}\s*$/u.test(line)) return false;
  if (/[.;,:]$/u.test(line) && !/^\d+(?:\.\d+)*[.)]?$/u.test(line)) return false;
  if (/^[A-Z0-9][A-Z0-9 &/,'’()\-–—:]{4,}$/u.test(line) && /[A-Z]{3}/u.test(line)) return true;
  // A numbered heading uses a short section number ("4.2", "10)"). A street
  // address or a year also starts with digits and is not a heading.
  if (/^\d{1,2}(?:\.\d{1,3}){0,3}[.)]?\s+[A-Z]/u.test(line)) {
    // A PDF hard-wraps a sentence that opens with a list number ("8. Goals and
    // objectives are clearly defined, tied to the need ..."). A heading names
    // its section in eight words or fewer.
    return line.split(/\s+/u).filter(Boolean).length <= 8;
  }
  if (/^(?:section|part|appendix|attachment|exhibit|schedule|chapter)\s+[A-Z0-9]/iu.test(line))
    return true;
  return false;
}

/** Split a document into heading-delimited sections while keeping exact offsets. */
export function splitDocumentSections(text: string): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let heading = "Document";
  let start = 0;
  for (const line of lineStarts(text)) {
    if (!looksLikeHeading(line.value)) continue;
    if (line.start > start) {
      const slice = text.slice(start, line.start).trim();
      if (slice) sections.push({ heading, start, end: line.start, text: slice });
    }
    heading = line.value.trim();
    start = line.start;
  }
  const tail = text.slice(start).trim();
  if (tail) sections.push({ heading, start, end: text.length, text: tail });
  return sections;
}

function splitLongSection(
  text: string,
  baseOffset: number,
  maxChars: number,
  overlapChars: number,
): Array<{ start: number; end: number; text: string }> {
  const pieces: Array<{ start: number; end: number; text: string }> = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + maxChars);
    if (end < text.length) {
      const paragraph = text.lastIndexOf("\n\n", end);
      const sentence = text.lastIndexOf(". ", end);
      const boundary = Math.max(paragraph, sentence);
      if (boundary > start + Math.floor(maxChars * 0.5)) end = boundary + 1;
    }
    pieces.push({
      start: baseOffset + start,
      end: baseOffset + end,
      text: text.slice(start, end).trim(),
    });
    if (end >= text.length) break;
    start = Math.max(0, end - overlapChars);
  }
  return pieces.filter((piece) => piece.text.length > 0);
}

/** Chunk sections into model-sized windows with overlap. Every character stays reachable. */
export function chunkDocumentSections(
  sections: readonly DocumentSection[],
  options: { maxChars?: number; overlapChars?: number } = {},
): DocumentChunk[] {
  const maxChars = options.maxChars ?? DEFAULT_CHUNK_CHARS;
  const overlapChars = options.overlapChars ?? DEFAULT_CHUNK_OVERLAP_CHARS;
  const chunks: DocumentChunk[] = [];
  let current: { start: number; end: number; headings: string[]; text: string } | null = null;

  const flush = () => {
    if (!current) return;
    const text = current.text.trim();
    if (text) {
      chunks.push({
        index: chunks.length,
        start: current.start,
        end: current.end,
        headings: current.headings,
        text,
      });
    }
    current = null;
  };

  for (const section of sections) {
    if (section.text.length > maxChars) {
      flush();
      for (const piece of splitLongSection(section.text, section.start, maxChars, overlapChars)) {
        chunks.push({
          index: chunks.length,
          start: piece.start,
          end: piece.end,
          headings: [section.heading],
          text: piece.text,
        });
      }
      continue;
    }
    if (current && current.text.length + section.text.length + 2 > maxChars) flush();
    if (!current) {
      current = { start: section.start, end: section.end, headings: [], text: "" };
    }
    current.text += `${current.text ? "\n\n" : ""}${section.text}`;
    current.end = section.end;
    current.headings.push(section.heading);
  }
  flush();
  return chunks;
}

const REQUIREMENT_SIGNAL =
  /(applicant|application|apply|proposal|narrative|question|prompt|criteri(?:a|on)|scor(?:e|ing)|evaluat|review|format(?:ting)?|page limit|word limit|character limit|upload|attach(?:ment)?|budget|cost[ -]?shar|matching|indirect|deadline|due date|eligib|requirement|instruction|submit)/giu;

function requirementDensity(chunk: DocumentChunk) {
  const matches = chunk.text.match(REQUIREMENT_SIGNAL)?.length ?? 0;
  const headingBonus = chunk.headings.some((heading) =>
    /(requirement|instruction|application|narrative|criteria|evaluation|budget|submission|format)/iu.test(
      heading,
    ),
  )
    ? 2
    : 0;
  return matches / Math.max(1, chunk.text.length / 1_000) + headingBonus;
}

/**
 * Choose which chunks the model reviews when a document is longer than the
 * per-request budget. Every chunk is still scanned deterministically.
 */
export function selectChunksForAi(
  chunks: readonly DocumentChunk[],
  limit: number,
): { selected: DocumentChunk[]; omitted: number } {
  if (chunks.length <= limit) return { selected: [...chunks], omitted: 0 };
  const ranked = [...chunks].sort((a, b) => requirementDensity(b) - requirementDensity(a));
  const selected = ranked.slice(0, Math.max(1, limit)).sort((a, b) => a.index - b.index);
  return { selected, omitted: chunks.length - selected.length };
}
