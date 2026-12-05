/**
 * A federal listing can be legally open to a for-profit and still be unusable:
 * NIH research grants list for-profit organizations as eligible, so eligibility
 * cannot remove them, and because they close soonest they fill the first pages a
 * founder sees. Relevance is decided before eligibility, not instead of it.
 *
 * The rule is deliberately narrow: it only matches instrument and title patterns
 * that are research programmes, and it never drops anything that names small
 * business, SBIR, STTR, or a commercial use of funds.
 */
const RESEARCH_PATTERNS: RegExp[] = [
  // Activity codes Grants.gov publishes in the title: R01, R21, R34, U01, P30, S10…
  /\((?:R|U|P|S|K|T|F)\d{2}\)\s*$/u,
  /\bshared instrumentation\b/iu,
  /\bresearch (?:core|center|centre|project|program|grant)\b/iu,
  /\bclinical trial\b/iu,
  /\bcooperative study group\b/iu,
  /\b(?:rheumatic|autoimmune|biomedical|genomic|epidemiolog)\w*\b/iu,
];

/** Anything that clearly belongs to a business applicant is never filtered. */
const BUSINESS_SIGNALS =
  /\bsmall business\b|\bSBIR\b|\bSTTR\b|\bcommercial(?:ization)?\b|\bentrepreneur\w*\b|\bmanufactur\w*\b|\bexport\w*\b/iu;

export function isResearchOnlyFederalListing(title: string, summary?: string | null): boolean {
  const haystack = `${title} ${summary ?? ""}`.trim();
  if (!haystack) return false;
  if (BUSINESS_SIGNALS.test(haystack)) return false;
  return RESEARCH_PATTERNS.some((pattern) => pattern.test(title) || pattern.test(haystack));
}
