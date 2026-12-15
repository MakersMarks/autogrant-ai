/**
 * Plain-language checks for the words a founder reads on the site.
 *
 * The site aims at a ninth-grade reading level. This is the working measure,
 * not a promise about every reader: Flesch-Kincaid grade from words per
 * sentence and syllables per word. Acronyms (EIN, SAM.gov, UEI) and numbers
 * count as one syllable, so a real term is not treated as hard reading.
 */

/** Vowel groups are counted after the silent endings common in English. */
export function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/gu, "");
  if (!clean) return 0;
  // An acronym or a short word is one beat: EIN, UEI, IRS, PDF, LLC.
  if (word.length <= 5 && word === word.toUpperCase() && /^[A-Z]+$/u.test(word)) return 1;
  if (clean.length <= 3) return 1;
  const trimmed = clean
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/u, "")
    .replace(/^y/u, "");
  const groups = trimmed.match(/[aeiouy]{1,2}/gu);
  return Math.max(1, groups?.length ?? 1);
}

/** Split text into sentences a reader would pause at. */
export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/gu, " ")
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z0-9“"'(])/u)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/** Words a reader sees: numbers count once, acronyms count once. */
export function countWords(sentence: string): number {
  return sentence
    .replace(/[$€£]\s?[\d,.]+/gu, " amount ")
    .split(/\s+/u)
    .filter((token) => /[A-Za-z0-9]/u.test(token)).length;
}

/** Flesch-Kincaid grade level. Returns 0 for text with fewer than 5 words. */
export function readingGrade(text: string): number {
  const sentences = splitSentences(text);
  let words = 0;
  let syllables = 0;
  let counted = 0;
  for (const sentence of sentences) {
    const tokens = sentence.match(/[A-Za-z][A-Za-z'’-]*/gu) ?? [];
    if (tokens.length < 5) continue;
    counted += 1;
    words += tokens.length;
    syllables += tokens.reduce((sum, token) => sum + countSyllables(token), 0);
  }
  if (!counted || !words) return 0;
  const score = 0.39 * (words / counted) + 11.8 * (syllables / words) - 15.59;
  return Math.max(0, Math.round(score * 10) / 10);
}

/** Sentences that read above the ninth-grade target or run too long. */
export function hardSentences(
  text: string,
  options: { maxGrade?: number; maxWords?: number } = {},
): Array<{ sentence: string; grade: number; words: number }> {
  const maxGrade = options.maxGrade ?? 9;
  const maxWords = options.maxWords ?? 22;
  return splitSentences(text)
    .filter((sentence) => countWords(sentence) >= 5)
    .map((sentence) => ({
      sentence,
      grade: readingGrade(sentence),
      words: countWords(sentence),
    }))
    .filter((item) => item.grade > maxGrade || item.words > maxWords);
}

export const READING_TARGET = { maxGrade: 9, maxWords: 22 } as const;
