import { splitSentences } from "@/lib/plain-language";

/**
 * Humanization checks for a draft: the patterns that make writing sound
 * machine-made or hard to follow. They report only. They never rewrite or
 * delete the founder's words.
 */

const HEADING_LINE = /^#{1,6}\s/u;
const LIST_LINE = /^(?:[-*+]|\d+[.)])\s+/u;

/** Words a reader sees, without markdown marks. */
function wordsIn(sentence: string): string[] {
  return sentence.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/gu) ?? [];
}

/** Paragraph bodies in order, with headings and list markers removed. */
function paragraphTexts(text: string): string[] {
  const out: string[] = [];
  for (const rawBlock of text.split(/\r?\n\s*\r?\n/u)) {
    const lines = rawBlock
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line && !HEADING_LINE.test(line) && !LIST_LINE.test(line))
      .map((line) => line.replace(/[*_`>#]/gu, " ").trim())
      .filter(Boolean);
    const body = lines.join(" ").replace(/\s+/gu, " ").trim();
    if (body) out.push(body);
  }
  return out;
}

export type OpenerRun = { opener: string; paragraphs: number };

/**
 * Paragraph opener pairs that repeat across `minimum` paragraphs in a row.
 * "Our team opened..." three times in a row reads as a template, not a person.
 */
export function repeatedParagraphOpeners(text: string, minimum = 3): OpenerRun[] {
  const openers = paragraphTexts(text)
    .map((paragraph) => {
      const words = wordsIn(paragraph);
      return words.length >= 2 ? words.slice(0, 2).join(" ").toLowerCase() : "";
    })
    .filter(Boolean);
  const runs: OpenerRun[] = [];
  let start = 0;
  for (let index = 1; index <= openers.length; index += 1) {
    if (index === openers.length || openers[index] !== openers[start]) {
      const length = index - start;
      const opener = openers[start] ?? "";
      if (length >= minimum && opener) runs.push({ opener, paragraphs: length });
      start = index;
    }
  }
  return runs;
}

export type LongSentenceDetail = {
  sentence: string;
  words: number;
  suggestion: string;
};

/** Sentences that run past `maxWords`, with the word count and a fix. */
export function longSentenceDetails(text: string, maxWords = 35): LongSentenceDetail[] {
  const plain = text
    .replace(/^#{1,6}\s+.*$/gmu, " ")
    .replace(/^(?:[-*+]|\d+[.)])\s+/gmu, " ")
    .replace(/[*_`>#]/gu, " ");
  return splitSentences(plain)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && wordsIn(sentence).length > maxWords)
    .map((sentence) => ({
      sentence,
      words: wordsIn(sentence).length,
      suggestion: "Split this sentence into two shorter sentences.",
    }));
}

/** Sentences that run past `maxWords`. Long sentences bury the point. */
export function longSentences(text: string, maxWords = 35): string[] {
  return longSentenceDetails(text, maxWords).map((item) => item.sentence);
}
