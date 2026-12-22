import type { Grant, UnifiedGrant } from "@/lib/grants";
import {
  factsFromSaved,
  screenEligibility,
  type EligibilityVerdict,
  type OwnerFacts,
  type ScreenProgram,
} from "@/lib/grants/eligibility-screen";
import { businessForIndustry, tradeFits } from "@/lib/grants/preview-fit";
import { einNeed, recordRequiresOperatingBusiness } from "@/lib/grants/grant-needs";
import { extractHardEligibilityLimits } from "@/lib/grants/hard-limits";

/**
 * The rules a pooled program publishes, in the shape the eligibility screen
 * reads. Every field comes from the record; a rule the record does not state is
 * left out, so it never blocks by accident.
 */
export function screenProgramForPool(pool: UnifiedGrant): ScreenProgram {
  const scope = pool.geographicScope;
  const states =
    scope?.level === "state_specific"
      ? (scope.allowedStates ?? []).filter((code) => code && code.toUpperCase() !== "ALL")
      : [];
  const cities = (scope?.allowedCities ?? []).filter(Boolean);
  const setAsides = [...(pool.setAsides ?? []), ...(pool.demographicSetAsides ?? [])].filter(
    Boolean,
  );
  const grantsGov = pool.poolTier === "federal";
  const requiresOperatingBusiness = recordRequiresOperatingBusiness({
    summaryText: pool.summaryText,
    prerequisites: pool.prerequisites,
  });

  return {
    title: pool.title,
    ...(states.length ? { states } : {}),
    ...(cities.length ? { cities } : {}),
    ...(setAsides.length ? { setAsides } : {}),
    ...(pool.minMonthsInBusiness ? { minMonthsInBusiness: pool.minMonthsInBusiness } : {}),
    ...(requiresOperatingBusiness ? { requiresOperatingBusiness: true } : {}),
    ...(pool.maxEmployees ? { maxEmployees: pool.maxEmployees } : {}),
    ...(pool.minEmployees ? { minEmployees: pool.minEmployees } : {}),
    ...(pool.maxAnnualRevenue !== undefined && pool.maxAnnualRevenue !== null
      ? { maxAnnualRevenue: pool.maxAnnualRevenue }
      : {}),
    ...(pool.minAge !== undefined && pool.minAge !== null ? { minAge: pool.minAge } : {}),
    ...(pool.maxAge !== undefined && pool.maxAge !== null ? { maxAge: pool.maxAge } : {}),
    ...(pool.eligibleIndustries?.length ? { eligibleIndustries: pool.eligibleIndustries } : {}),
    ...(pool.excludedIndustries?.length ? { excludedIndustries: pool.excludedIndustries } : {}),
    ...(pool.requiredLicenses?.length ? { requiredLicenses: pool.requiredLicenses } : {}),
    ...(pool.stageTags?.length ? { stageTags: pool.stageTags } : {}),
    ...(pool.eligibleEntityTypes.length && !pool.eligibleEntityTypes.includes("for_profit")
      ? { allowsForProfit: false }
      : {}),
    ...(grantsGov ? { federal: true, requiresUei: true } : {}),
    // Only the grant's own checked words can make an EIN a rule.
    ...(einNeed(pool).status === "required" ? { requiresEin: true } : {}),
  };
}

/**
 * The verdict for a program the owner is about to open. The trade test runs
 * first so a program for another industry is named even while facts are
 * missing; then every published rule the record carries is checked.
 */
type EligibilityGrant = Pick<
  Grant,
  "id" | "title" | "funder" | "eligibilityReason" | "screen" | "summaryText" | "prerequisites"
>;

/** A program's published operating rule, whether stored on its screen or its words. */
function screenForGrant(grant: EligibilityGrant): ScreenProgram {
  const base = grant.screen ?? { title: grant.title };
  const limits = extractHardEligibilityLimits(
    [
      grant.title,
      grant.summaryText ?? "",
      grant.eligibilityReason ?? "",
      ...(grant.prerequisites ?? []),
    ]
      .filter(Boolean)
      .join("\n"),
  );
  const needsOperating = recordRequiresOperatingBusiness({
    summaryText: grant.summaryText,
    prerequisites: grant.prerequisites,
    eligibilityLine: grant.eligibilityReason,
  });
  return {
    ...base,
    ...(base.minMonthsInBusiness === undefined && limits.minMonthsInBusiness !== undefined
      ? { minMonthsInBusiness: limits.minMonthsInBusiness }
      : {}),
    ...(base.maxEmployees === undefined && limits.maxEmployees !== undefined
      ? { maxEmployees: limits.maxEmployees }
      : {}),
    ...(base.minEmployees === undefined && limits.minEmployees !== undefined
      ? { minEmployees: limits.minEmployees }
      : {}),
    ...(base.maxAnnualRevenue === undefined && limits.maxAnnualRevenue !== undefined
      ? { maxAnnualRevenue: limits.maxAnnualRevenue }
      : {}),
    ...(base.minAge === undefined && limits.minAge !== undefined ? { minAge: limits.minAge } : {}),
    ...(base.maxAge === undefined && limits.maxAge !== undefined ? { maxAge: limits.maxAge } : {}),
    ...(base.eligibleIndustries === undefined && limits.eligibleIndustries?.length
      ? { eligibleIndustries: limits.eligibleIndustries }
      : {}),
    ...(base.excludedIndustries === undefined && limits.excludedIndustries?.length
      ? { excludedIndustries: limits.excludedIndustries }
      : {}),
    ...(base.requiredLicenses === undefined && limits.requiredLicenses?.length
      ? { requiredLicenses: limits.requiredLicenses }
      : {}),
    ...(base.stageTags === undefined && limits.stageTags?.length
      ? { stageTags: limits.stageTags }
      : {}),
    ...(needsOperating && !base.requiresOperatingBusiness
      ? { requiresOperatingBusiness: true }
      : {}),
  };
}

export function draftVerdictForFacts(
  facts: OwnerFacts,
  grant: EligibilityGrant,
  industry: string,
  options: { includeSam?: boolean } = {},
): EligibilityVerdict {
  const business = businessForIndustry(industry);
  const fits = tradeFits(
    {
      id: grant.id,
      title: grant.title,
      funder_name: grant.funder,
      funder: grant.funder,
      is_rolling: false,
      // Only the program's own name decides a trade mismatch. A broad summary
      // that happens to list another industry must not lock a draft.
      summary_text: null,
      deadline_text: null,
      amount_max: null,
      close_date: null,
      states: null,
    },
    business,
  );
  if (!fits) {
    return {
      status: "blocked",
      reason: `This program is for a different trade, not ${business.label.toLowerCase()}.`,
      missing: [],
      code: "different_trade",
    };
  }
  const screen = screenForGrant(grant);
  const profileText = industry.trim()
    ? `${industry} ${business.label} ${business.words.join(" ")}`
    : "";
  return screenEligibility(facts, screen, { ...options, industryText: profileText });
}

/** The same verdict from a saved profile and the owner's saved answers. */
export function draftVerdict(
  grant: EligibilityGrant,
  profile: Record<string, unknown> | null | undefined,
  saved: unknown,
  industry: string,
  options: { includeSam?: boolean } = {},
): EligibilityVerdict {
  return draftVerdictForFacts(factsFromSaved(profile, saved), grant, industry, options);
}
