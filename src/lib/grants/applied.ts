import type { ProposalDraft } from "@/lib/autopilot";

export type AppliedGrant = {
  id: string;
  title: string;
  /** ISO timestamp of when the application was created. */
  at: string;
};

/**
 * A grant applied to in the last year is probably the same cycle. Older
 * applications resurface so an annual program can be applied to again.
 */
export const RECENT_APPLICATION_MONTHS = 12;

const APPLIED_STATUSES: readonly ProposalDraft["status"][] = [
  "submitted",
  "under_review",
  "awarded",
];

/**
 * Applications the applicant has actually sent (or won) recently. Drafts and
 * submission-ready proposals are not applications yet; a `not_selected` result
 * is excluded so a rejected program can be tried again.
 */
export function recentlyAppliedGrants(
  proposals: readonly Pick<ProposalDraft, "grantId" | "grantTitle" | "status" | "createdAt">[],
  now: Date = new Date(),
): AppliedGrant[] {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - RECENT_APPLICATION_MONTHS);
  const cutoffMs = cutoff.getTime();

  const seen = new Set<string>();
  const applied: AppliedGrant[] = [];
  for (const proposal of proposals) {
    if (!APPLIED_STATUSES.includes(proposal.status)) continue;
    const id = proposal.grantId.trim();
    if (!id || seen.has(id)) continue;
    const createdAt = Date.parse(proposal.createdAt);
    if (Number.isNaN(createdAt) || createdAt < cutoffMs) continue;
    seen.add(id);
    applied.push({
      id,
      title: proposal.grantTitle.trim() || "Tracked application",
      at: new Date(createdAt).toISOString(),
    });
  }
  return applied;
}
