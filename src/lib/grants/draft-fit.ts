import { businessStageFromLifecycle } from "@/lib/business-stage";
import type { Grant, UnifiedGrant } from "@/lib/grants";
import {
  factsFromSaved,
  screenEligibility,
  type EligibilityVerdict,
  type OwnerFacts,
  type ScreenProgram,
} from "@/lib/grants/eligibility-screen";
import { businessForIndustry, tradeFits } from "@/lib/grants/preview-fit";
import { einNeed } from "@/lib/grants/grant-needs";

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

  return {
    title: pool.title,
    ...(states.length ? { states } : {}),
    ...(cities.length ? { cities } : {}),
    ...(setAsides.length ? { setAsides } : {}),
    ...(pool.minMonthsInBusiness ? { minMonthsInBusiness: pool.minMonthsInBusiness } : {}),
    ...(pool.maxEmployees ? { maxEmployees: pool.maxEmployees } : {}),
    ...(pool.minEmployees ? { minEmployees: pool.minEmployees } : {}),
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
export function draftVerdictForFacts(
  facts: OwnerFacts,
  grant: Pick<Grant, "id" | "title" | "funder" | "eligibilityReason" | "screen">,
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
  return screenEligibility(facts, grant.screen ?? { title: grant.title }, options);
}

/** The same verdict from a saved profile and the owner's saved answers. */
export function draftVerdict(
  grant: Pick<Grant, "id" | "title" | "funder" | "eligibilityReason" | "screen">,
  profile: Record<string, unknown> | null | undefined,
  saved: unknown,
  industry: string,
  options: { includeSam?: boolean } = {},
): EligibilityVerdict {
  const lifecycle = profile?.["lifecycle_stage"];
  if (
    (grant.id === "shophand-small-business-boost-grant" ||
      grant.id === "shophand-small-business-boost") &&
    typeof lifecycle === "string" &&
    businessStageFromLifecycle(lifecycle) === "pre_launch"
  ) {
    return {
      status: "blocked",
      reason:
        "Shophand requires an actively operating business. Apply in a future round once you have launched.",
      missing: [],
    };
  }
  return draftVerdictForFacts(factsFromSaved(profile, saved), grant, industry, options);
}
