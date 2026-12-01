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

/** Open programs and closed/between-cycle directory entries both belong in the pool. */
export function isCurrentOrDirectoryGrant(
  grant: Pick<UnifiedGrant, "directoryOnly" | "isRolling" | "closeDate" | "status">,
): boolean {
  return grant.directoryOnly === true || isUnifiedGrantOpen(grant);
}
