/**
 * The catalogue only holds programs AutoGrant can actually carry from listing to
 * application package. A program with no reachable application page, no named
 * funder, or almost no description cannot be drafted against, so it is not
 * listed at all rather than shown as a dead end.
 */
type GrantUrlFields = {
  directApplyUrl?: string | undefined;
  officialApplicationUrl?: string | undefined;
  sourceSolicitationUrl?: string | undefined;
};

const isHttpUrl = (value: string | undefined): value is string =>
  typeof value === "string" && /^https?:\/\/\S+$/iu.test(value.trim());

/** The first usable program/application URL, or an empty string. */
export function grantApplicationUrl(grant: GrantUrlFields): string {
  const candidates = [
    grant.officialApplicationUrl,
    grant.directApplyUrl,
    grant.sourceSolicitationUrl,
  ];
  return candidates.find(isHttpUrl)?.trim() ?? "";
}

export function isDraftableGrant(
  grant: {
    title?: string | undefined;
    funderName?: string | undefined;
    summaryText?: string | undefined;
    prerequisites?: readonly string[] | undefined;
    requiresRepayment?: boolean | undefined;
    isDilutive?: boolean | undefined;
  } & GrantUrlFields,
): boolean {
  if (!grant.title?.trim() || !grant.funderName?.trim()) return false;
  if (grant.requiresRepayment === true || grant.isDilutive === true) return false;
  // A description or stated requirements: something to draft from.
  const summary = (grant.summaryText ?? "").replace(/\s+/gu, " ").trim();
  const hasRequirements = (grant.prerequisites ?? []).some((item) => item.trim().length > 0);
  if (summary.length === 0 && !hasRequirements) return false;
  return grantApplicationUrl(grant).length > 0;
}
