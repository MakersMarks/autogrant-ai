/**
 * Absolute claims have no number to ground them, so a writer can assert a fact
 * the founder never proved: "the only licensed provider", "patented",
 * "certified". A reviewer treats each of these as a promise and asks for the
 * document behind it.
 *
 * This check is deliberately simple. For each claim shape it only asks whether
 * ANY supplied fact uses the same word. That keeps a true claim out of the
 * report and accepts a claim the founder's own evidence makes. It is a prompt
 * to the founder, not a verdict, and it never edits the draft.
 */

export type ClaimFinding = {
  /** The claim wording as the draft wrote it. */
  claim: string;
  /** The whole sentence that carries the claim. */
  sentence: string;
  /** What the founder can do about it. */
  reason: string;
};

type ClaimRule = {
  pattern: RegExp;
  /** A supplied fact that uses this word supports the claim. */
  support: RegExp;
  reason: string;
};

const CLAIM_RULES: readonly ClaimRule[] = [
  {
    pattern: /\bthe only\b[^.!?]{0,80}/iu,
    support: /\bonly\b/iu,
    reason: "Add the document that shows no one else offers this, or say what is true instead.",
  },
  {
    pattern: /\bfirst (?:to|in|ever)\b[^.!?]{0,80}/iu,
    support: /\bfirst\b/iu,
    reason: "Add the document or date that proves you were first, or drop the claim.",
  },
  {
    pattern: /\b(?:patented|patent-pending)\b/iu,
    support: /\bpatent/iu,
    reason: "Add the patent or application number, or drop the claim.",
  },
  {
    pattern: /\bcertified\b/iu,
    support: /\bcertif/iu,
    reason: "Add the certificate you hold, or name the standards you follow instead.",
  },
  {
    pattern: /\baccredited\b/iu,
    support: /\baccredit/iu,
    reason: "Add the accreditation record, or drop the claim.",
  },
  {
    pattern: /\blicen[cs]ed\b/iu,
    support: /\blicen[cs]/iu,
    reason: "Add the licence you hold, or say that a licence is not required.",
  },
  {
    pattern: /\baward-winning\b/iu,
    support: /\baward/iu,
    reason: "Name the award and the year, or drop the claim.",
  },
  {
    pattern: /\bguaranteed\b/iu,
    support: /\bguarantee/iu,
    reason: "A grant cannot guarantee a result. State the result you expect instead.",
  },
  {
    pattern: /\b(?:the )?(?:largest|biggest)\b/iu,
    support: /\b(?:largest|biggest)\b/iu,
    reason: "Add the source for the size comparison, or give your own count.",
  },
  {
    pattern: /\bunique\b/iu,
    support: /\bunique\b/iu,
    reason: "Name what is different in concrete terms instead of calling it unique.",
  },
];

/**
 * Claims in `draft` that no supplied fact mentions. `sources` is the text the
 * writer was given: intake values, budget lines, Vault evidence and the notice's
 * own wording.
 */
export function unsupportedClaims(
  draft: string,
  sources: readonly string[],
  limit = 8,
): ClaimFinding[] {
  const support = sources.join("\n");
  if (!support.trim() || !draft.trim()) return [];
  const found: ClaimFinding[] = [];
  const seen = new Set<string>();
  for (const raw of draft.split(/(?<=[.!?])\s+/u)) {
    const sentence = raw.replace(/\s+/gu, " ").trim();
    if (!sentence) continue;
    // A word inside an exclusive claim ("the only licensed provider") is part
    // of that claim, not a second finding.
    const claimed: Array<{ start: number; end: number }> = [];
    for (const rule of CLAIM_RULES) {
      const match = sentence.match(rule.pattern);
      if (!match || match.index === undefined) continue;
      const start = match.index;
      const end = start + match[0].length;
      if (claimed.some((range) => start >= range.start && end <= range.end)) continue;
      if (rule.support.test(support)) continue;
      const claim = match[0].replace(/\s+/gu, " ").trim();
      if (!claim || seen.has(claim)) continue;
      seen.add(claim);
      claimed.push({ start, end });
      found.push({ claim, sentence, reason: rule.reason });
    }
    if (found.length >= limit) break;
  }
  return found;
}
