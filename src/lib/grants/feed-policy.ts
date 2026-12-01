import { isUnifiedGrantOpen, type UnifiedGrant } from "@/lib/grants";

/**
 * Program directories are deliberately visible even when the current cycle is
 * closed. They tell the applicant what the program will ask for and when to
 * come back, but they must never be presented as an actionable match.
 */
export function isProgramDirectoryGrant(grant: Pick<UnifiedGrant, "directoryOnly">): boolean {
  return grant.directoryOnly === true;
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
