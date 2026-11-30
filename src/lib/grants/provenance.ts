export type GrantProvenanceSource = "Grants.gov" | "SBIR.gov";

/**
 * Tags each result with the source that actually returned it, at the moment
 * results arrive. Inferring a source from a title is unreliable: a Grants.gov
 * notice can mention SBIR/STTR, and SBIR.gov records have no agency field, so
 * they are indistinguishable from curated programs once mapped to a
 * UnifiedGrant.
 *
 * A Map is used rather than a plain object so a grant id such as "constructor"
 * cannot resolve to an inherited member and be rendered as a source.
 */
export function buildProvenanceMap(
  grantsGovGrants: readonly { id: string }[],
  sbirGrants: readonly { id: string }[],
): Map<string, GrantProvenanceSource> {
  const provenance = new Map<string, GrantProvenanceSource>();
  for (const grant of grantsGovGrants) provenance.set(grant.id, "Grants.gov");
  for (const grant of sbirGrants) provenance.set(grant.id, "SBIR.gov");
  return provenance;
}

/**
 * Note for the expanded listing details. The timestamp is our fetch time,
 * never a funder confirmation of the deadline or eligibility.
 */
export function liveProvenanceNote(source: GrantProvenanceSource, timestamp?: string): string {
  const when = timestamp ? `at ${timestamp}` : "when this search ran";
  return `Fetched from ${source} ${when}. That is our fetch time, not a funder confirmation — the official announcement is authoritative.`;
}

export const CURATED_PROVENANCE_NOTE =
  "Curated AutoGrant record, not a live feed. Confirm the current cycle, deadline, and eligibility on the funder's official page.";
