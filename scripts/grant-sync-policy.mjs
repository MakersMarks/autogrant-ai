// One policy for the nightly grant writers. The TypeScript app has the same
// rules in src/lib/grants/feed-policy.ts; keep the two in step. This module is
// plain ESM so the GitHub Actions Node scripts can import it without a build.
//
// AutoGrant presents non-dilutive funding only. A loan, guarantee, equity,
// royalty, or offtake program is a real option, but it is not a grant.

export const REPAYABLE_PROGRAM_IDS = new Set([
  // IEDA Innovation Continuum: royalty agreements or low-interest loans.
  "ia-ieda-pocr",
  "ia-ieda-demo",
  "ia-ieda-demonstration-fund",
  "ia-ieda-innovation-acceleration",
  "ia-ieda-innovation-expansion",
  "ia-ieda-targeted-small-business",
  // TSB certification itself offers no funding; the TSB loan/guarantee program does.
  "ia-ieda-tsb",
  // Live IowaGrants.gov rows that older runs stored under generated IDs.
  "iowagrants-426239",
  "iowagrants-621079",
  // Directory entries that are financial intermediaries, not grant programs:
  // Gold House Ventures is an equity fund; Native CDFIs are loan funds.
  "gold-house-ventures",
  "native-cdfi-network",
]);

const REPAYABLE_TITLE =
  /\b(?:loans?|revolving|guaranty|guarantees?|guarantor|loan\s+guarantee|guaranteed\s+loan|forgivable\s+loans?|interest[- ]free\s+loans?|financing\s+program|financing\s+facility|credit\s+facility|line\s+of\s+credit|royalt(?:y|ies)|equity\s+(?:investment|financing)|private\s+equity|venture\s+equity|equity\s+for\s+founders|offtake|streaming\s+agreement|convertible\s+note|safe\s+note|warrant\s+coverage|revenue[- ](?:based|share)\s+financing)\b/i;

const REPAYABLE_NEUTRAL_TITLE =
  /\b(?:proof\s+of\s+commercial\s+relevance|pocr|(?:iowa\s+)?demonstration\s+fund|(?:iowa\s+)?innovation\s+acceleration\s+fund|(?:iowa\s+)?innovation\s+expansion\s+fund|targeted\s+small\s+business(?:\s*\([^)]*\))?\s+(?:program|loans?|financial\s+assistance))\b/i;

const ALLOWED_LOAN_AWARD = /\b(?:loan\s+repayment|loan\s+forgiveness)\b/gi;

/**
 * True when a synced record must never be written to site_grants. Titles and
 * known IDs only: summary text is classified by the app guard, which is
 * negation-aware. Filtering summaries here would delete legitimate grants
 * such as "no equity investment is required" before a reader ever sees them.
 */
export function isRepayableGrant({ id, title }) {
  if (REPAYABLE_PROGRAM_IDS.has(String(id))) return true;
  const remainder = String(title ?? "").replace(ALLOWED_LOAN_AWARD, " ");
  return REPAYABLE_TITLE.test(remainder) || REPAYABLE_NEUTRAL_TITLE.test(remainder);
}
