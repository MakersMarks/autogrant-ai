import { isUnifiedGrantOpen, type UnifiedGrant } from "@/lib/grants";
import { isJunkGrantListing, isJunkListingTitle } from "@/lib/grants/listing-quality";
import {
  isNonDilutiveProgramId,
  isNonDilutiveText,
  isNonDilutiveTitle,
} from "../../../supabase/functions/_shared/repayable-policy.mjs";

export {
  isNonDilutiveProgramId,
  isNonDilutiveText,
  isNonDilutiveTitle,
} from "../../../supabase/functions/_shared/repayable-policy.mjs";

/**
 * Program directories are deliberately visible even when the current cycle is
 * closed. They tell the applicant what the program will ask for and when to
 * come back, but they must never be presented as an actionable match.
 */
export function isProgramDirectoryGrant(grant: Pick<UnifiedGrant, "directoryOnly">): boolean {
  return grant.directoryOnly === true;
}

/** A federal listing has a title plus a description and eligibility prose. */
export function isNonDilutiveListing(
  title: string,
  ...text: Array<string | null | undefined>
): boolean {
  return (
    !isJunkListingTitle(title) &&
    isNonDilutiveTitle(title) &&
    isNonDilutiveText(text.filter(Boolean).join(" "))
  );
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
  summary_text?: string | null | undefined;
  sourceUrl?: string | undefined;
  portalUrl?: string | undefined;
  portal_url?: string | null | undefined;
  directApplyUrl?: string | undefined;
  direct_apply_url?: string | null | undefined;
  officialApplicationUrl?: string | undefined;
  official_application_url?: string | null | undefined;
}): boolean {
  return (
    isNonDilutiveProgramId(grant.id) &&
    !isJunkGrantListing(grant) &&
    grant.requiresRepayment !== true &&
    grant.isDilutive !== true &&
    isNonDilutiveTitle(grant.title) &&
    isNonDilutiveText(grant.summaryText ?? grant.summary_text ?? "")
  );
}

/**
 * A curated grant is actionable only when it is open, not a directory entry,
 * scored eligible, and free to enter. A founder chasing non-dilutive money
 * should never have to risk cash to be considered: a $15–$25 entry fee across a
 * dozen applications is real money to her, and it buys nothing if she loses.
 * The only exception is a program whose own rules publish a hardship waiver, so
 * the application costs nothing when the fee is waived on request.
 */
export function isActionableGrant(
  grant: Pick<UnifiedGrant, "directoryOnly" | "status" | "isRolling" | "closeDate"> &
    Partial<Pick<UnifiedGrant, "isFreeToApply" | "feeWaivedOnRequest">>,
  scoreEligible: boolean,
): boolean {
  if (!scoreEligible) return false;
  if (grant.directoryOnly === true) return false;
  if (grant.status === "closed" || grant.status === "archived") return false;
  if (grant.isFreeToApply === false && grant.feeWaivedOnRequest !== true) return false;
  return isUnifiedGrantOpen(grant);
}

/** True when the applicant can be considered without paying an entry fee. */
export function isFreeToEnter(
  grant: Pick<UnifiedGrant, "isFreeToApply" | "feeWaivedOnRequest">,
): boolean {
  return grant.isFreeToApply !== false || grant.feeWaivedOnRequest === true;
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
