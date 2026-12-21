import { HAS_NUMBER_WORD } from "./number-words";
import { parseSections } from "./rubric-score";

/**
 * Find the paragraphs that say nothing a reviewer can check.
 *
 * A paragraph is "generic" when it is long but carries no number and no named
 * place, partner or person. That is the shape of a sentence a model writes when
 * it has no fact: it sounds full and proves nothing. The check reports the
 * paragraph so the founder adds one real detail. It never rewrites or deletes.
 */

/** An explicit measurement plan is analytical work, not filler. */
const METHOD_OR_MEASURE =
  /\b(?:baseline|follow-up)\s+(?:survey|measure|data|interview)|\bpre\/?post\b|\bcompar(?:e|ison)\b|\btrack(?:s|ed|ing)?\b|\bmetric\b|\boutcome measure|\bdata collection\b|\bmonitor(?:s|ed|ing)?\b/iu;

/** A capitalized word that is not the first word of a sentence: a name or place. */
function hasNamedDetail(paragraph: string): boolean {
  const sentences = paragraph.split(/(?<=[.!?])\s+/u);
  return sentences.some((sentence) => {
    const words = sentence.split(/\s+/u).filter(Boolean);
    // Skip the first word of each sentence, which is capitalized by grammar.
    return words.slice(1).some((word) => /^[A-Z][a-z]{2,}/u.test(word.replace(/^[^A-Za-z]+/u, "")));
  });
}

export type LowDensityParagraph = {
  section: string;
  paragraph: string;
  words: number;
  excerpt: string;
  suggestion: string;
};

function excerptOf(paragraph: string): string {
  const flat = paragraph.replace(/\s+/gu, " ").trim();
  return flat.length > 160 ? `${flat.slice(0, 157).trimEnd()}...` : flat;
}

/**
 * Paragraphs of 30 words or more with no figure and no named detail. Shorter
 * paragraphs are not checked, because a short transition sentence is normal.
 * Each result keeps the paragraph excerpt and one inline fix suggestion.
 */
export function genericParagraphDetails(
  text: string,
  minimumWords = 30,
): LowDensityParagraph[] {
  const sections = parseSections(text);
  const blocks = sections.length
    ? sections.map((section) => ({
        heading: section.title,
        paragraphs: section.body.split(/\n\s*\n/u),
      }))
    : [{ heading: "", paragraphs: text.split(/\n\s*\n/u) }];
  const found: LowDensityParagraph[] = [];
  for (const block of blocks) {
    for (const raw of block.paragraphs) {
      const paragraph = raw.trim();
      if (!paragraph || /^(?:[-*+]|\d+[.)])\s+/u.test(paragraph)) continue;
      const words = paragraph.split(/\s+/u).filter(Boolean).length;
      if (words < minimumWords) continue;
      if (HAS_NUMBER_WORD.test(paragraph)) continue;
      if (hasNamedDetail(paragraph)) continue;
      if (METHOD_OR_MEASURE.test(paragraph)) continue;
      found.push({
        section: block.heading,
        paragraph,
        words,
        excerpt: excerptOf(paragraph),
        suggestion:
          "Add one metric (a count, percent, dollar amount or date) and one named partner or place. Or cut the paragraph.",
      });
    }
  }
  return found;
}

/** Headings of low-density paragraphs, kept for the older summary callers. */
export function genericParagraphs(text: string, minimumWords = 30): string[] {
  return genericParagraphDetails(text, minimumWords).map((item) => item.section);
}

/** One sentence for the audit, or "" when every long paragraph has a detail. */
export function genericParagraphSummary(headings: readonly string[]): string {
  if (!headings.length) return "";
  const where = [...new Set(headings.filter(Boolean))];
  return `${headings.length} paragraph${headings.length === 1 ? "" : "s"} ${headings.length === 1 ? "has" : "have"} no number and no named place or partner${where.length ? ` (${where.map((item) => `"${item}"`).join(", ")})` : ""}. Add one real detail or remove the paragraph.`;
}
