import type { Grant, UnifiedGrant } from "@/lib/grants";
import { screenProgramForPool } from "@/lib/grants/draft-fit";
import type { SavedGrant } from "@/lib/grants/watchlist";
import type { ProposalDraft } from "@/lib/autopilot";

/**
 * A saved opportunity carries only the facts the feed stored. Keep those facts
 * and send the founder to the official page for anything the row does not state.
 * The summary stays a description, so the eligibility line says only what is true:
 * the listing did not state who may apply.
 */
export function grantFromSaved(saved: SavedGrant, sectorCode: string): Grant {
  const summaryText = saved.summaryText?.trim();
  return {
    id: saved.id,
    title: saved.title,
    funder: saved.funder,
    amount: saved.amount || "Not listed",
    fit: "",
    tier: "[Saved]",
    categoryCode: sectorCode,
    eligibilityReason:
      "The saved listing does not state who may apply. Confirm current eligibility and the open funding cycle on the official funder site.",
    deadline: saved.deadline || "Check current cycle",
    ...(saved.deadline ? { closeDate: saved.deadline } : {}),
    ...(summaryText ? { summaryText } : {}),
    ...(saved.requiredDocuments?.length ? { requiredDocuments: saved.requiredDocuments } : {}),
    ...(saved.url ? { officialUrl: saved.url } : {}),
  };
}

/**
 * Converts a curated/pooled opportunity into the Grant shape the proposal studio
 * receives. A machine `closeDate` wins over descriptive deadline text so the
 * tracker can seed a real calendar deadline; rolling and directory-only programs
 * keep their honest wording instead of inventing a date.
 */
/**
 * Reopen a saved application in the studio. A checked directory row supplies
 * its current links and eligibility; otherwise the minimal saved facts are
 * enough to load the saved draft and notice read.
 */
export function grantFromSavedProposal(
  proposal: Pick<ProposalDraft, "grantId" | "grantTitle" | "funder" | "amount">,
  programs: readonly UnifiedGrant[],
  sectorCode: string,
  saved: readonly SavedGrant[] = [],
): Grant {
  const program = programs.find((row) => row.id === proposal.grantId);
  if (program) return grantFromPool(program, sectorCode);
  const savedGrant = saved.find((row) => row.id === proposal.grantId);
  return {
    id: proposal.grantId,
    title: proposal.grantTitle,
    funder: proposal.funder?.trim() || "Funder not listed",
    amount: proposal.amount?.trim() || "Not listed",
    fit: "",
    tier: "[Saved]",
    categoryCode: sectorCode,
    eligibilityReason:
      "Saved application. Confirm current eligibility and the open funding cycle on the official funder site.",
    deadline: "Check current cycle",
    ...(savedGrant?.requiredDocuments?.length
      ? { requiredDocuments: savedGrant.requiredDocuments }
      : {}),
  };
}

export function grantFromPool(pool: UnifiedGrant, sectorCode: string): Grant {
  const tier =
    pool.grantTier ??
    (pool.poolTier === "state_territory"
      ? "State"
      : pool.poolTier === "corporate_diversity"
        ? "Corporate"
        : "Foundation");
  const closeDate = pool.closeDate?.trim();
  const deadline = pool.directoryOnly
    ? "Check current cycle"
    : closeDate || (pool.isRolling ? "Rolling" : pool.deadline?.trim() || "Check current cycle");

  return {
    id: pool.id,
    title: pool.title,
    funder: pool.funderName,
    amount: pool.directoryOnly
      ? "Check the official program for current award details"
      : pool.awardCeiling
        ? `$${(pool.awardFloor ?? 0).toLocaleString("en-US")} - $${pool.awardCeiling.toLocaleString("en-US")}`
        : "Not listed",
    fit: "",
    awardCeiling: pool.awardCeiling > 0 ? pool.awardCeiling : null,
    awardFloor: pool.awardFloor > 0 ? pool.awardFloor : null,
    tier: `[${tier}]`,
    categoryCode: sectorCode,
    eligibilityReason: `${pool.summaryText} Confirm current eligibility and open funding cycle on the official funder site.`,
    deadline,
    ...(closeDate ? { closeDate } : {}),
    ...(pool.costSharingRequired ? { costSharingRequired: true } : {}),
    ...(pool.summaryText ? { summaryText: pool.summaryText } : {}),
    ...(pool.prerequisites?.length ? { prerequisites: pool.prerequisites } : {}),
    ...(pool.requiredDocuments?.length ? { requiredDocuments: pool.requiredDocuments } : {}),
    officialUrl: pool.officialApplicationUrl || pool.directApplyUrl,
    guidelinesUrl: pool.sourceSolicitationUrl || pool.sourceUrl || pool.directApplyUrl,
    ...(pool.publicWinnerHistoryUrl ? { publicWinnerHistoryUrl: pool.publicWinnerHistoryUrl } : {}),
    screen: screenProgramForPool(pool),
  };
}
