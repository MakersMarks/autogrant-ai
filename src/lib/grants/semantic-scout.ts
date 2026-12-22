import {
  entityRequirementDisqualification,
  extractBusinessSemanticProfile,
  isForProfitEntity,
  semanticScoutTerms,
  semanticTradeDisqualification,
  stageRequirementDisqualification,
  type BusinessSemanticInput,
  type BusinessSemanticProfile,
} from "@/lib/grants/business-semantic-profile";
import { isNonDilutiveListing } from "@/lib/grants/feed-policy";
import { costShareObligation, step2ListingFromGrant } from "@/lib/grants/step2-verdict";

export type SemanticScoutListing = {
  id: string;
  title: string;
  funder?: string | null;
  amount?: string | null;
  awardFloor?: number | null;
  awardCeiling?: number | null;
  deadline?: string | null;
  summary?: string | null;
  description?: string | null;
  eligibilitySummary?: string | null;
  eligibility?: readonly string[] | null;
  url?: string | null;
  source?: string | null;
  directoryOnly?: boolean | null;
  costSharingRequired?: boolean | null;
  costSharingPercentage?: number | null;
  costSharing?: boolean | null;
};

export type SemanticScoutMatch = SemanticScoutListing & {
  fitReason: string;
  score: number;
  matchedTerms: string[];
  source: string;
};

export type SemanticScoutContext = {
  profile: BusinessSemanticInput;
  entityType?: string | null | undefined;
  lifecycleStage?: string | null | undefined;
  monthsInBusiness?: number | null | undefined;
  demographics?: readonly string[] | null | undefined;
  cashMatchAvailable?: number | null | undefined;
  limit?: number | undefined;
};

function listingText(listing: SemanticScoutListing): string {
  return [
    listing.title,
    listing.funder,
    listing.summary,
    listing.description,
    listing.eligibilitySummary,
    ...(listing.eligibility ?? []),
  ]
    .filter(Boolean)
    .join(" ");
}

export function listingAmount(listing: SemanticScoutListing): string {
  if (listing.amount?.trim()) return listing.amount.trim();
  const ceiling = listing.awardCeiling ?? null;
  const floor = listing.awardFloor ?? null;
  if (ceiling && floor && ceiling !== floor) {
    return `$${floor.toLocaleString("en-US")} to $${ceiling.toLocaleString("en-US")}`;
  }
  if (ceiling) return `Up to $${ceiling.toLocaleString("en-US")}`;
  if (floor) return `From $${floor.toLocaleString("en-US")}`;
  return "Amount not listed";
}

function compactList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/**
 * The deterministic fit explanation used by the Stark explanation tool and by
 * every match justification. It only reads the listing text and the founder's
 * profile; it never guesses a rule the notice does not state.
 */
export function explainGrantFitForListing(
  listing: SemanticScoutListing,
  context: Pick<
    SemanticScoutContext,
    "profile" | "entityType" | "lifecycleStage" | "monthsInBusiness" | "cashMatchAvailable"
  >,
): { verdict: "FIT" | "CAUTION" | "NO_GO"; reason: string; disqualifiers: string[] } {
  const semantic = extractBusinessSemanticProfile(context.profile);
  const text = listingText(listing);
  const disqualifiers: string[] = [];
  const trade = semanticTradeDisqualification(semantic, text);
  if (trade) disqualifiers.push(trade);
  const entity = entityRequirementDisqualification(context.entityType, text);
  if (entity) disqualifiers.push(entity);
  const stage = stageRequirementDisqualification(
    context.lifecycleStage,
    context.monthsInBusiness,
    text,
  );
  if (stage) disqualifiers.push(stage);
  if (!isNonDilutiveListing(listing.title, text, listing.eligibilitySummary ?? "", "")) {
    disqualifiers.push("No-Go: This is a loan, equity, or repayment arrangement, not a grant.");
  }
  if (disqualifiers.length) {
    return { verdict: "NO_GO", reason: disqualifiers.join(" "), disqualifiers };
  }
  const obligation = costShareObligation(
    step2ListingFromGrant({
      id: listing.id,
      title: listing.title,
      summaryText: listing.summary ?? listing.description ?? "",
      description: listing.description ?? "",
      eligibilityNotes: listing.eligibilitySummary ?? "",
      costSharingRequired: listing.costSharingRequired ?? listing.costSharing ?? null,
      costSharingPercentage: listing.costSharingPercentage ?? null,
      awardFloor: listing.awardFloor ?? null,
      awardCeiling: listing.awardCeiling ?? null,
      funderName: listing.funder ?? "",
    }),
  );
  if (obligation.required && context.cashMatchAvailable === 0) {
    const amount =
      obligation.cashAmount !== null
        ? `$${obligation.cashAmount.toLocaleString("en-US")}`
        : obligation.percentage !== null
          ? `a ${obligation.percentage}%`
          : "a";
    return {
      verdict: "CAUTION",
      reason: `Caution: Requires ${amount} cash match. Your intake says $0 is available for matching funds.`,
      disqualifiers: [],
    };
  }
  if (obligation.required) {
    return {
      verdict: "CAUTION",
      reason: `${obligation.label} ${obligation.detail}`.trim(),
      disqualifiers: [],
    };
  }
  const terms = semanticScoutTerms(semantic).all;
  const lower = text.toLowerCase();
  const matched = terms.filter((term) => lower.includes(term.toLowerCase())).slice(0, 3);
  const fit = matched.length
    ? `Matches your ${compactList(matched)} focus.`
    : semantic.productType === "software_digital"
      ? "General business funding with no physical-trade requirement found in the listing."
      : `General small business funding with no conflicting trade or entity rule found for your ${semantic.productType.replaceAll("_", " ")} profile.`;
  return { verdict: "FIT", reason: fit, disqualifiers: [] };
}

/**
 * Filter and rank listings from any source with the same semantic gates. Every
 * rejected listing is dropped, not just demoted: non-dilutive, trade, entity,
 * stage, and cost-share-with-no-match rules are hard gates.
 */
export function scoutMatchesFromListings(
  listings: readonly SemanticScoutListing[],
  context: SemanticScoutContext,
): SemanticScoutMatch[] {
  const semantic: BusinessSemanticProfile = extractBusinessSemanticProfile(context.profile);
  const terms = semanticScoutTerms(semantic, { demographics: context.demographics });
  const seen = new Set<string>();
  const matches: SemanticScoutMatch[] = [];
  for (const listing of listings) {
    const id = String(listing.id ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const explanation = explainGrantFitForListing(listing, context);
    if (explanation.verdict === "NO_GO") continue;
    const text =
      `${listing.title} ${listing.summary ?? ""} ${listing.description ?? ""}`.toLowerCase();
    const t1 = terms.tier1.filter((term) => text.includes(term.toLowerCase()));
    const t2 = terms.tier2.filter((term) => text.includes(term.toLowerCase()));
    const t3 = terms.tier3.filter((term) => text.includes(term.toLowerCase()));
    const matchedTerms = [...new Set([...t1, ...t2, ...t3])];
    let score = t1.length * 8 + t2.length * 3 + t3.length * 2;
    if (/federal/iu.test(listing.source ?? "")) score += 1;
    if (listing.directoryOnly) score -= 1;
    if (t1.length === 0 && t2.length === 0 && t3.length === 0) {
      // Keep a generic program only when it says it serves this kind of
      // business. A blind listing with no fit signal is not a match.
      const generic =
        semantic.productType === "software_digital"
          ? /\b(?:small business|technology|innovation|entrepreneur|startup|software|saas|artificial intelligence|ai)\b/iu
          : /\b(?:small business|entrepreneur|startup|local)\b/iu;
      if (!generic.test(text)) continue;
      score = 1;
    }
    matches.push({
      ...listing,
      source: listing.source || "AutoGrant directory",
      score,
      matchedTerms,
      fitReason: explanation.reason,
    });
  }
  const limit = Math.min(Math.max(context.limit ?? 5, 1), 10);
  return matches
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, limit);
}

/** Build a compact prompt block used by Stark's scout tool result. */
export function formatScoutMatch(match: SemanticScoutMatch, index: number): string {
  return `${index + 1}. ${match.title} (${match.funder || "Funder not listed"}) — ${listingAmount(match)}. ${match.fitReason} Deadline: ${match.deadline || "not listed"}. Source: ${match.source}. Grant ID: ${match.id}.`;
}

export function founderEntityIsForProfit(entityType: string | null | undefined): boolean {
  return isForProfitEntity(entityType);
}
