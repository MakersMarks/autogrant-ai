import { isUnifiedGrantOpen, type UnifiedGrant } from "@/lib/grants";

/**
 * Program directories are deliberately visible even when the current cycle is
 * closed. They tell the applicant what the program will ask for and when to
 * come back, but they must never be presented as an actionable match.
 */
export function isProgramDirectoryGrant(grant: Pick<UnifiedGrant, "directoryOnly">): boolean {
  return grant.directoryOnly === true;
}

/**
 * A narrow title guard for listings that arrive without repayment flags, such
 * as an external feed. It catches a debt or ownership instrument without
 * hiding legitimate grants such as a "loan repayment" award.
 */
const REPAYABLE_TITLE_PATTERN =
  /\b(?:loans?|revolving|guaranty|loan\s+guarantee|guaranteed\s+loan|financing\s+program|financing\s+facility|credit\s+facility|line\s+of\s+credit|royalt(?:y|ies)|equity\s+(?:investment|financing|stake|for\s+(?:founders?|companies|businesses|startups?))|private\s+equity|venture\s+equity|offtake|streaming\s+agreement|forgivable\s+loan|interest[- ]free\s+loan|revenue[- ](?:based|share)\s+(?:financing|agreement|note)|convertible\s+note|safe\s+note|warrant\s+coverage|guarantee(?:s)?|guarantor)\b/i;

/**
 * These are grants that pay down someone else's loan, not loans themselves, so
 * the broad word "loan" must not hide them. The phrase is removed before the
 * rest of the title is checked, so "Loan Repayment and Loan Guarantee Program"
 * still fails on its loan guarantee.
 */
const ALLOWED_LOAN_AWARD = /\b(?:loan\s+repayment|loan\s+forgiveness)\b/gi;

/**
 * Iowa debt programs whose official names do not contain a debt word. Live
 * IowaGrants.gov rows get generated IDs, so the name itself must be enough.
 */
const REPAYABLE_NEUTRAL_TITLE =
  /\b(proof\s+of\s+commercial\s+relevance|pocr|(?:iowa\s+)?demonstration\s+fund|(?:iowa\s+)?innovation\s+acceleration\s+fund|(?:iowa\s+)?innovation\s+expansion\s+fund|targeted\s+small\s+business(?:\s*\([^)]*\))?\s+(?:program|loans?|financial\s+assistance))\b/i;

/**
 * Programs seeded outside the typed registry (the shared site_grants table and
 * its sync function) need an explicit block list; their titles do not always
 * mention debt or ownership.
 */
const REPAYABLE_PROGRAM_IDS = new Set([
  "ia-ieda-pocr",
  "ia-ieda-demo",
  "ia-ieda-demonstration-fund",
  "ia-ieda-innovation-acceleration",
  "ia-ieda-innovation-expansion",
  "ia-ieda-targeted-small-business",
  // The live Iowa sync uses a shorter ID for the TSB program page, whose
  // certification offers no funding while the TSB loan/guarantee program does.
  "ia-ieda-tsb",
  // Directory entries that are financial intermediaries rather than grant
  // programs: Gold House Ventures is an equity fund, and Native CDFIs are
  // loan funds. Their pages do not offer a non-dilutive grant.
  "gold-house-ventures",
  "native-cdfi-network",
]);

/**
 * A neutral program name can still describe a loan, royalty, or equity deal in
 * its summary. These phrases are specific enough not to hide an ordinary grant
 * that merely mentions debt (for example, "funds cannot repay existing debt").
 */
const REPAYABLE_TEXT_PATTERN = new RegExp(
  [
    "\\b(?:0\\s*%|zero|low|below[- ]market)[- ]interest\\s+(?:loans?|financing|debt)\\b",
    "\\binterest[- ]bearing\\s+(?:loans?|notes?|debt)\\b",
    "\\binterest[- ]free\\s+(?:loans?|financing|debt)\\b",
    "\\b(?:venture|bridge|mezzanine|working[- ]capital)\\s+(?:debt|loans?|financing)\\b",
    // "Short-term debt" is ordinary eligibility text; a term loan is the instrument.
    "\\b(?<!short-)term\\s+loans?\\b",
    "\\bforgivable\\s+(?:loan|loans|advance)\\b",
    "\\b(?:loan|loans)\\s+guarantee(?:s)?\\b",
    "\\b(?:loan|loans)\\s+(?:of|up\\s+to)\\s+\\$?[\\d,]+",
    "\\b(?:primarily|mostly|structured|provided|offered)\\s+(?:as|in)\\s+(?:loans?|royalt(?:y|ies)|equity)\\b",
    "\\b(?:provides?|offers?|makes?|awards?|issues?)\\s+(?:up\\s+to\\s+\\$?[\\d,]+\\s+)?(?:low-interest\\s+|zero-interest\\s+)?loans?\\b",
    "\\bequity\\s+(?:investment|financing|stake)\\b",
    "\\broyalt(?:y|ies)\\s+(?:arrangements?|agreements?|interests?)\\b",
    "\\bconvertible\\s+(?:note|instrument|debt)\\b",
    "\\b(?:simple\\s+agreement\\s+for\\s+future\\s+equity|safe\\s+note)\\b",
    "\\brecoverable\\s+grant\\b",
    "\\brepayable\\s+grant\\b",
    "\\bdebt\\s+financing\\b",
    "\\brevenue[- ](?:based|share)\\s+(?:financing|agreement|note)\\b",
    "\\b(?:award|prize|grant|funding|investment)\\s+is\\s+(?:an?\\s+)?(?:equity|loan|royalt(?:y|ies))\\b",
    "\\b(?:award|prize|grant|funding|investment)\\s+includes?\\s+(?:a\\s+)?(?:equity|royalt(?:y|ies))\\b",
    "\\bin\\s+exchange\\s+for\\s+(?:equity|ownership|a\\s+stake|stock)\\b",
    "\\b\\d+(?:\\.\\d+)?\\s*%\\s*royalt(?:y|ies)\\b",
    "\\broyalt(?:y|ies)\\s+(?:of|on)\\s+(?:revenue|sales|gross|net)\\b",
    "\\$\\s?[\\d,]+(?:\\.\\d+)?\\s+(?:loan|loans)\\b",
    "\\b(?:loan|loans)\\s+for\\s+(?:equipment|working\\s+capital|inventory|real\\s+estate|construction)\\b",
    "\\bofftake\\s+(?:prepayment|agreement|contract|commitment)\\b",
    "\\bstreaming\\s+(?:agreement|deal)\\b",
    "\\bprepayment\\s+(?:of|against)\\s+(?:mineral|gold|production|revenue)\\b",
    "\\b(?:a|an|the)\\s+loan\\s+(?:is|will\\s+be|was)\\b",
    "\\b(?:award|prize|grant|funding|investment)\\s+includes?\\s+(?:an?\\s+)?(?:warrants?|stock\\s+options?|convertible\\s+preferred(?:\\s+stock)?|safe\\s+note|simple\\s+agreement\\s+for\\s+future\\s+equity)\\b",
    "\\bsafe\\s+note\\b",
    "\\bconvertible\\s+preferred(?:\\s+stock)?\\b",
    "\\b(?:funder|investor|sponsor|company)\\s+(?:takes|receives|gets|holds)\\s+(?:an?\\s+)?(?:equity|ownership|stake)\\b",
    "\\b(?:revenue|profit)\\s+share\\b",
    "\\bnet\\s+smelter\\s+return\\b",
    "\\bNSR\\s+royalt(?:y|ies)\\b",
    "\\b(?:award|grant|funding|instrument|capital)\\s+is\\s+(?:repayable|dilutive)\\b",
    "\\b(?:this(?:\\s+(?:program|award|grant|fund))?|it|the\\s+(?:program|award|grant|prize|funding|investment|opportunity|fund))\\s+is\\s+(?:an?\\s+)?(?:loans?|guarantee|guaranty|equity|royalt(?:y|ies)|offtake|debt)\\b",
    "\\b(?:award|program|grant|fund|prize)\\s+includes?\\s+(?:an?\\s+)?(?:loans?|guarantee|guaranty|equity|royalt(?:y|ies)|offtake)\\b",
    "\\brepayment\\s+(?:is|will\\s+be)\\s+required\\b",
    "\\bnet\\s+smelter\\s+(?:return|royalt(?:y|ies))\\b",
    // Mining-finance acronyms only in their instrument sense. Bare NPI is also
    // a healthcare provider identifier, and NSR/GORR appear in ordinary text.
    "\\b(?:NSR|GORR|NPI)\\s+(?:royalt(?:y|ies)|interest|payment)\\b",
    "\\b\\d+(?:\\.\\d+)?\\s*%\\s*(?:NSR|GORR|NPI)\\b",
    "\\b(?:NSR|GORR|NPI)\\s+of\\s+\\d+(?:\\.\\d+)?\\s*%",
    "\\bgross\\s+overriding\\s+royalt(?:y|ies)\\b",
    "\\boverriding\\s+royalt(?:y|ies)\\b",
    "\\bnet\\s+profits?\\s+interest\\b",
    "\\bcarried\\s+interest\\b",
    "\\bproduction\\s+payment\\b",
    "\\b(?:gold|silver|copper|metal|mineral)\\s+(?:stream|offtake)\\b",
    "\\bstream(?:ing)?\\s+(?:agreement|deal)\\b",
    "\\b(?:will|may|is\\s+to|are\\s+to|must|has\\s+to|have\\s+to)\\s+be\\s+repaid\\b",
    "\\b(?:partially|partly)\\s+repayable\\b",
    "\\bbacked\\s+by\\s+(?:a\\s+)?guarantee\\b",
    "\\bsecured\\s+by\\s+(?:a\\s+)?guarantee\\b",
    "\\b(?:award|program|grant|fund|prize|this(?:\\s+(?:program|award|grant|fund))?|it)\\s+(?:is|includes?|offers?|provides?|involves?|carries|comes?\\s+with|contains?|has)\\s+(?:an?\\s+|partly\\s+|partially\\s+|mostly\\s+|primarily\\s+)?(?:loans?|guarantee|guaranty|equity|royalt(?:y|ies)|offtake|warrants?|stock\\s+options?|convertible\\s+preferred(?:\\s+stock)?)\\b",
    "\\b(?:award|program|grant|fund|this(?:\\s+program)?|it)\\s+is\\s+(?:an?\\s+)?debt\\b",
    "\\b(?:program|award|grant|funder|it)\\s+(?:offers?|provides?)\\s+(?:an?\\s+)?(?:loans?|guarantee|guaranty|equity|royalt(?:y|ies)|offtake)\\b",
    "\\b(?:must|has\\s+to|have\\s+to)\\s+be\\s+repaid\\b",
    "\\brequires?\\s+repayment\\b",
    "\\b(?:is|are|be)\\s+repayable\\b",
    "\\b(?:is|are|be)\\s+dilutive\\b",
    "\\b(?:provides?|offers?|issues?|backs?|makes?)\\s+(?:a\\s+)?(?:loan\\s+|credit\\s+|debt\\s+)?guarantee(?:s)?\\b",
    "\\b(?:loan|credit|debt|export|working[- ]capital)\\s+guarantee(?:s)?\\b",
    "\\bguarantee(?:s)?\\s+(?:program|fund|facility|scheme|agreement|instrument|of\\s+(?:a\\s+)?loan|(?:a\\s+)?(?:loan|loans|credit|debt|financing|repayment))\\b",
    "\\bguaranteed\\s+(?:loans?|financing|debt|lending)\\b",
    "\\bguarantor\\b",
    "\\bguaranty\\b",
    "\\bcredit\\s+enhancement\\b",
    "\\bpartial\\s+guarantee\\b",
    "\\bstandby\\s+letter\\s+of\\s+credit\\b",
  ].join("|"),
  "gi",
);

/** Uppercase SAFE is the financing instrument; lowercase "safe" is ordinary English. */
const SAFE_ACRONYM = /\bSAFE\b/;
const SAFE_INSTRUMENT =
  /\b(?:award|prize|grant|funding|investment|program|this|it)\s+(?:includes?|is)\s+(?:an?\s+)?safe\b/i;

/** A debt phrase is allowed when no/not/cannot sits just before it... */
const NEGATION_BEFORE_INSTRUMENT =
  /\b(?:no|not|cannot|can't|may\s+not|without|never|zero)\b(?:\s+[A-Za-z]+){0,3}\s*$/i;

/** "Funds may not be used for long-term debt" prohibits the instrument. */
const PROHIBITED_USE_BEFORE =
  /\b(?:(?:may|will|shall|must|can)\s+not|cannot|can't)\s+be\s+used\s+(?:for|to\s+(?:pay|repay|service|cover|fund))\s+(?:[A-Za-z]+-)?\s*$/i;

/** "Debt financing is not an allowed use" does the same after the phrase. */
const PROHIBITED_USE_AFTER =
  /^\s*(?:(?:is|are|was|were|remains?)\s+)?(?:not|isn't|aren't)\s+(?:an?\s+)?(?:allowed|allowable|eligible|permitted)\s+(?:use|cost|expense|purpose|activity)\b/i;

/** ...or when the instrument is immediately described as not required/available. */
const NEGATION_AFTER_INSTRUMENT =
  /^\s*(?:(?:is|are|was|were)\s+)?(?:not\s+(?:be\s+)?(?:required|available|offered|included|part\s+of|permitted|allowed|necessary|needed|repayable|dilutive|eligible|open|accepted|awarded|provided)|(?:isn't|aren't|won't|cannot|can't)\s+(?:be\s+)?(?:required|available|offered|included|permitted|allowed|necessary|needed)|(?:will|would)\s+not\s+be\s+(?:required|available|offered|included|permitted|allowed|necessary|needed)|never\s+(?:required|available|offered))\b/i;

function withoutAllowedLoanAwards(value: string): string {
  ALLOWED_LOAN_AWARD.lastIndex = 0;
  return value.replace(ALLOWED_LOAN_AWARD, " ");
}

export function isNonDilutiveText(text: string | undefined): boolean {
  const value = withoutAllowedLoanAwards(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!value) return true;
  if (SAFE_ACRONYM.test(value) && SAFE_INSTRUMENT.test(value)) return false;
  REPAYABLE_TEXT_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = REPAYABLE_TEXT_PATTERN.exec(value)) !== null) {
    const before = value.slice(Math.max(0, match.index - 48), match.index);
    const after = value.slice(match.index + match[0].length, match.index + match[0].length + 48);
    // A "debt-free" grant and a "royalty-free" license are the opposite of
    // repayable/dilutive; "equity training" is a program activity, not ownership.
    const benignFree =
      /^\s*[- ]?free\b/i.test(after) && /(?:loan|debt|equity|royalt(?:y|ies))/i.test(match[0]);
    const benignEquityActivity =
      /^\s+(?:training|building|education|workshop|counseling|initiative|office|department)\b/i.test(
        after,
      ) && /\bequity\b/i.test(match[0]);
    if (benignFree || benignEquityActivity) continue;
    if (
      !NEGATION_BEFORE_INSTRUMENT.test(before) &&
      !NEGATION_AFTER_INSTRUMENT.test(after) &&
      !PROHIBITED_USE_BEFORE.test(before) &&
      !PROHIBITED_USE_AFTER.test(after)
    ) {
      return false;
    }
    if (match[0].length === 0) REPAYABLE_TEXT_PATTERN.lastIndex += 1;
  }
  return true;
}

export function isNonDilutiveTitle(title: string): boolean {
  const remainder = withoutAllowedLoanAwards(title);
  return !REPAYABLE_TITLE_PATTERN.test(remainder) && !REPAYABLE_NEUTRAL_TITLE.test(remainder);
}

/** A federal listing has a title plus a description and eligibility prose. */
export function isNonDilutiveListing(
  title: string,
  ...text: Array<string | null | undefined>
): boolean {
  return isNonDilutiveTitle(title) && isNonDilutiveText(text.filter(Boolean).join(" "));
}

export function isNonDilutiveProgramId(id: string): boolean {
  return !REPAYABLE_PROGRAM_IDS.has(id);
}

/**
 * AutoGrant presents non-dilutive funding only. A loan, guarantee, equity, or
 * royalty program is a real option, but it is not a grant and must never appear
 * in Matched Grants or a Copilot grant answer.
 */
export function isNonDilutiveGrant(grant: {
  id: string;
  title: string;
  requiresRepayment?: boolean | undefined;
  isDilutive?: boolean | undefined;
  summaryText?: string | undefined;
}): boolean {
  return (
    isNonDilutiveProgramId(grant.id) &&
    grant.requiresRepayment !== true &&
    grant.isDilutive !== true &&
    isNonDilutiveTitle(grant.title) &&
    isNonDilutiveText(grant.summaryText)
  );
}

/** A curated grant is actionable only when it is open, not a directory entry, and scored eligible. */
export function isActionableGrant(
  grant: Pick<UnifiedGrant, "directoryOnly" | "status" | "isRolling" | "closeDate">,
  scoreEligible: boolean,
): boolean {
  if (!scoreEligible) return false;
  if (grant.directoryOnly === true) return false;
  if (grant.status === "closed" || grant.status === "archived") return false;
  return isUnifiedGrantOpen(grant);
}

/** The small-grant tier: where the Copilot's search starts and registry search defaults. */
export const SMALL_GRANT_CEILING = 25_000;

/**
 * The Copilot must never hide a program that fits the applicant's own goal, so its
 * search ceiling rises to the saved funding goal (stored as text, e.g. "$50,000")
 * when that is larger than the small-grant tier.
 */
export function defaultSearchAwardCeiling(fundingGoal: string | null | undefined): number {
  const goal = Number(String(fundingGoal ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(goal) && goal > SMALL_GRANT_CEILING ? goal : SMALL_GRANT_CEILING;
}

/** Open programs and closed/between-cycle directory entries both belong in the pool. */
export function isCurrentOrDirectoryGrant(
  grant: Pick<UnifiedGrant, "directoryOnly" | "isRolling" | "closeDate" | "status">,
): boolean {
  return grant.directoryOnly === true || isUnifiedGrantOpen(grant);
}
