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

/**
 * The advisor must never hide a program that fits the applicant's own goal. Search
 * defaults to the small-grant tier and is raised to the saved funding goal when
 * that is larger. Accepts "$50,000", "50k", "50000", and a plain number.
 */
export function defaultSearchAwardCeiling(fundingGoal: unknown, minimum = 25_000): number {
  const text = String(fundingGoal ?? "")
    .toLowerCase()
    .replace(/,/gu, "");
  const match = /(\d+(?:\.\d+)?)\s*(k|m)?/u.exec(text);
  if (!match) return minimum;
  const scale = match[2] === "k" ? 1_000 : match[2] === "m" ? 1_000_000 : 1;
  const value = Number(match[1]) * scale;
  return Number.isFinite(value) && value > minimum ? value : minimum;
}

/** Open programs and closed/between-cycle directory entries both belong in the pool. */
export function isCurrentOrDirectoryGrant(
  grant: Pick<UnifiedGrant, "directoryOnly" | "isRolling" | "closeDate" | "status">,
): boolean {
  return grant.directoryOnly === true || isUnifiedGrantOpen(grant);
}
