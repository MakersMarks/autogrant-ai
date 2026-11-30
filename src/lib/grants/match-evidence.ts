const CAVEAT_PATTERN = /^(?:no |not |none |listed set-aside|required vault|restricted to|0 of )/i;

export type MatchEvidence = { evidence: string[]; caveats: string[] };

/**
 * `qualificationProof` mixes positive matches with limits ("No category match…", "0 of 4
 * Vault documents…"). Separating them keeps a card from presenting a caveat as a reason.
 */
export function summarizeMatchEvidence(proofs: readonly string[] | undefined): MatchEvidence {
  const seen = new Set<string>();
  const evidence: string[] = [];
  const caveats: string[] = [];
  for (const raw of proofs ?? []) {
    const line = raw.trim();
    if (!line || seen.has(line)) continue;
    seen.add(line);
    (CAVEAT_PATTERN.test(line) ? caveats : evidence).push(line);
  }
  return { evidence, caveats };
}
