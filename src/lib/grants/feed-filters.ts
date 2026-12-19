import type { UnifiedGrant } from "@/lib/grants";
import { grantAwardScaleSignals, isLastChance, matchesAmount } from "@/lib/grants-gov/rules";
import { sectorCodesForText } from "@/lib/grants/sector-gate";
import { visibleSamTextLines } from "@/lib/grants/sam-registration";

type SearchableGrant = {
  title?: string | null;
  funderName?: string | null;
  funder?: string | null;
  summaryText?: string | null;
  deadline?: string | null;
  prerequisites?: readonly string[] | null;
  industryTags?: readonly string[] | null;
};

/**
 * Search matches the words a founder sees on a card: program name, funder,
 * summary, deadline and listed requirements. Every typed word must appear.
 */
export function matchesGrantQuery(grant: SearchableGrant, query: string | null | undefined) {
  const tokens = (query ?? "").toLowerCase().split(/\s+/u).filter(Boolean);
  if (!tokens.length) return true;
  const haystack = [
    grant.title ?? "",
    grant.funderName ?? grant.funder ?? "",
    grant.summaryText ?? "",
    grant.deadline ?? "",
    ...visibleSamTextLines(grant.prerequisites),
    ...(grant.industryTags ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** Days until a curated program closes, or null for a rolling program. */
export function poolDaysLeft(
  grant: Pick<UnifiedGrant, "isRolling" | "closeDate">,
  todayIso: string,
) {
  if (grant.isRolling) return null;
  const close = grant.closeDate?.slice(0, 10);
  if (!close) return null;
  const closeMs = Date.parse(`${close}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  if (!Number.isFinite(closeMs) || !Number.isFinite(todayMs)) return null;
  return Math.ceil((closeMs - todayMs) / 86_400_000);
}

const SECTOR_NAICS: Record<string, readonly string[]> = {
  BC: ["21", "22", "23", "31-33", "42", "44-45", "48-49", "52", "54", "55", "56", "71", "72", "81"],
  ST: ["51"],
  AG: ["11"],
  HL: ["62"],
  CD: ["53", "61", "92"],
};

function sectorCategoriesForGrant(grant: UnifiedGrant): string[] {
  const text = [grant.title, ...(grant.industryTags ?? [])].join(" ");
  const locked = sectorCodesForText(text);
  const categories = new Set<string>();
  for (const code of locked) {
    for (const [category, codes] of Object.entries(SECTOR_NAICS)) {
      if (codes.includes(code)) categories.add(category);
    }
  }
  if (
    /\b(?:community|regional|neighborhood|rural)\s+(?:development|revitalization|improvement|planning)\b/iu.test(
      text,
    )
  ) {
    categories.add("CD");
  }
  // A general small business program with no trade lock belongs to Business
  // and Commerce. A trade-locked program stays in the sectors it names.
  if (categories.size === 0) categories.add("BC");
  return [...categories];
}

/** True when the federal sector choice fits the program's own trade signals. */
export function matchesPoolSector(grant: UnifiedGrant, category: string | null | undefined) {
  const selected = (category ?? "").split("|").filter(Boolean);
  if (!selected.length) return true;
  const categories = sectorCategoriesForGrant(grant);
  return selected.some((code) => categories.includes(code));
}

/**
 * The eligibility select uses Grants.gov codes. Pool records name applicant
 * types directly, so translate the chosen group instead of ignoring it.
 */
export function matchesPoolEligibility(
  grant: UnifiedGrant,
  eligibility: string | null | undefined,
) {
  if (!eligibility) return true;
  const types = new Set(grant.eligibleEntityTypes ?? []);
  if (types.size === 0) return true;
  const codes = eligibility.split("|").filter(Boolean);
  const wantsForProfit = codes.includes("23") || codes.includes("22");
  const wantsNonprofit = codes.includes("12") || codes.includes("13");
  const wantsIndividual = codes.includes("21");
  if (!wantsForProfit && !wantsNonprofit && !wantsIndividual) return true;
  if (wantsForProfit && types.has("for_profit")) return true;
  if (
    wantsNonprofit &&
    (types.has("nonprofit_501c3") || types.has("fiscal_sponsor") || types.has("church"))
  ) {
    return true;
  }
  if (wantsIndividual && types.has("individual")) return true;
  return false;
}

export type PoolFeedFilter = {
  keyword?: string | null;
  category?: string | null;
  eligibility?: string | null;
  minAmt?: number;
  maxAmt?: number;
  deadline?: string;
  awardScaleOnly?: boolean;
  todayIso?: string;
};

/** Apply the visible feed controls to a curated pool or directory program. */
export function matchesPoolFilters(grant: UnifiedGrant, filter: PoolFeedFilter) {
  if (!matchesGrantQuery(grant, filter.keyword)) return false;
  if (!matchesPoolSector(grant, filter.category)) return false;
  if (!matchesPoolEligibility(grant, filter.eligibility)) return false;
  if (
    !matchesAmount(
      { awardCeiling: grant.awardCeiling > 0 ? grant.awardCeiling : null },
      filter.minAmt ?? 0,
      filter.maxAmt ?? 0,
    )
  ) {
    return false;
  }
  const deadline = filter.deadline ?? "any";
  if (deadline !== "any") {
    const days = poolDaysLeft(grant, filter.todayIso ?? new Date().toISOString().slice(0, 10));
    if (days === null) return false;
    if (deadline === "last" && !isLastChance(days)) return false;
    if ((deadline === "30" || deadline === "90") && days > Number(deadline)) return false;
  }
  if (
    filter.awardScaleOnly &&
    grantAwardScaleSignals({
      awardCeiling: grant.awardCeiling > 0 ? grant.awardCeiling : null,
      numberOfAwards: grant.awardCount ?? 0,
    }).length === 0
  ) {
    return false;
  }
  return true;
}
