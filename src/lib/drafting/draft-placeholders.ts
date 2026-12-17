/** A bracket the writer leaves for a missing fact: "[City]", "[$X,XXX]". */
const BRACKET = /\[([^\]\n]{1,80})\](?!\()/gu;

/** Distinct bracketed placeholders, in the order they appear. */
export function findBracketPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(BRACKET)) {
    const value = match[0]?.trim() ?? "";
    // A citation marker such as "[1]" is not a missing fact.
    if (!value || /^\[\s*\d+\s*\]$/u.test(value)) continue;
    found.add(value);
    if (found.size >= 40) break;
  }
  return [...found];
}

