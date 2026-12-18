import { topicalRelevance } from "@/lib/grants-gov/relevance";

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
  /\bresearch (?:core|center|centre|project|program|grant|access|enterprise|infrastructure|capacity|proposals?)\b/iu,
  /\bclinical trial\b/iu,
  /\bcooperative study group\b/iu,
  /\b(?:rheumatic|autoimmune|biomedical|genomic|epidemiolog)\w*\b/iu,
  /\b(?:science of organizations|sociology|social science)\b/iu,
  /\b(?:basic|fundamental|applied|scientific|behavioral)\s+research\b/iu,
  /\bbroad agency announcements?\b/iu,
  /\bfield[- ]initiated projects?\b/iu,
];

/** Anything that clearly belongs to a business applicant is never filtered. */
const BUSINESS_SIGNALS =
  /\bsmall business\b|\bSBIR\b|\bSTTR\b|\bcommercial(?:ization)?\b|\bentrepreneur\w*\b|\bmanufactur\w*\b|\bexport\w*\b/iu;

/**
 * A title that itself names a small-business program is a business program.
 * A summary line that says "small businesses may apply" is not: every federal
 * notice lists who may apply, so it said nothing about whether the work fits
 * an Iowa software founder (for example a marine-education grant in Alaska).
 */
const BUSINESS_TITLE_SIGNALS =
  /\bsmall[- ]business(?:es)?\b|\bSBIR\b|\bSTTR\b|\bcommerciali[sz]\w*\b|\bentrepreneur\w*\b|\bstartups?\b|\b(?:minority|women|woman|veteran)[- ]owned\b|\bsmall manufacturer\b/iu;

/** Social-service and housing notices that a general small business cannot use. */
const NON_BUSINESS_NOTICE =
  /\b(?:unaccompanied (?:alien )?children|residential services for|home study and post-release|office of refugee resettlement|foster care|child welfare|rental assistance|housing assistance|social services)\b/iu;

export function isNonBusinessFederalNotice(title: string, summary?: string | null): boolean {
  if (BUSINESS_SIGNALS.test(title)) return false;
  return NON_BUSINESS_NOTICE.test(`${title} ${summary ?? ""}`);
}

export function isResearchOnlyFederalListing(title: string, summary?: string | null): boolean {
  const titleText = String(title ?? "");
  const haystack = `${titleText} ${summary ?? ""}`.trim();
  if (!haystack) return false;
  // A summary can mention "entrepreneurial organizations" in a basic-research
  // notice, so only the title may rescue a listing from the research rule.
  if (BUSINESS_SIGNALS.test(titleText)) return false;
  return RESEARCH_PATTERNS.some((pattern) => pattern.test(haystack));
}

/**
 * A notice that says it is not a competition is not a grant a founder can win.
 * Grants.gov carries many of these: a single-source award, a notice of intent,
 * or a "not a request for proposals" page. They have no closing date, so the
 * feed would otherwise treat them as rolling and show them forever.
 */
const NOT_A_COMPETITION =
  /\b(?:single[- ]source|sole[- ]source|non[- ]competitive|notice of intent(?: to award)?|intends? to award|intention to (?:award|fund)|not a request for (?:proposals|applications)|no (?:applications|proposals) (?:are|will be) (?:accepted|solicited))\b/iu;

export function isNonCompetitiveFederalNotice(title: string, summary?: string | null): boolean {
  return NOT_A_COMPETITION.test(`${title} ${summary ?? ""}`);
}

/**
 * A federal notice with no business signal must at least name the founder's own
 * work in its title. This is what keeps a walrus study, a river study and a
 * deaf-blind training grant out of a software founder's matches, while a small
 * business program and a program that names the founder's trade still pass.
 */
export function isBusinessRelevantFederalListing(
  title: string,
  summary: string | null | undefined,
  profileText: string,
): boolean {
  const text = `${title} ${summary ?? ""}`.trim();
  if (!text) return false;
  if (isNonCompetitiveFederalNotice(title, summary)) return false;
  if (isNonBusinessFederalNotice(title, summary)) return false;
  if (isResearchOnlyFederalListing(title, summary)) return false;
  const titleText = String(title ?? "");
  if (BUSINESS_TITLE_SIGNALS.test(titleText)) return true;
  if (BUSINESS_SIGNALS.test(titleText)) return true;
  // With no profile words there is no honest basis to drop a listing.
  if (!profileText.trim()) return true;
  return topicalRelevance({ title, description: summary ?? "" }, profileText) >= 0.2;
}
