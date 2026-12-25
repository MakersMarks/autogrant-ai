import { isFreeToEnter } from "@/lib/grants/feed-policy";
import { isUnusableFederalNotice } from "@/lib/grants-gov/federal-preview";
import {
  decodePreviewText,
  dedupePreviewRows,
  isBusinessPreviewProgram,
  normalizePreviewCriteria,
  type PreviewProgram,
  type PreviewRegion,
} from "@/lib/grants/preview-ranking";
import { regionFromScope } from "@/lib/grants/preview-fit";
import { mapSiteGrantsForFeed, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";
import { removedGrantIds } from "@/lib/grants/merge-sources";
import { isUnifiedGrantOpen, type UnifiedGrant } from "@/lib/grants";
import {
  deadlineLocalDate,
  hasDeadlineDetail,
  resolveDeadlineDetail,
} from "@/lib/grants/deadline-detail";
import { hasFunderIdentity, resolveFunderIdentity } from "@/lib/grants/funder-identity";
import { applyOpportunityAudit, isConfirmedOpenOpportunity } from "@/lib/grants/opportunity-status";

/**
 * The live half of the public grant directory.
 *
 * The checked directory file is small and hand-reviewed. The `site_grants`
 * table is refreshed by GitHub Actions several times a day: federal notices
 * from Grants.gov, SBIRT topics from DSIP, state portals and local programs.
 * This module turns those rows into the same `PreviewProgram` shape the public
 * pages already render, so the directory count grows and shrinks on its own as
 * the table changes. No row is invented here; the same safety rules as the
 * signed-in feed run first.
 *
 * A row is kept only when it:
 * - is a grant, not a loan, equity or royalty deal, and is free to enter;
 * - can be drafted against (has a funder, a summary and a working link);
 * - names for-profit or small-business applicants;
 * - states an award amount and a current deadline (or a rolling window);
 * - is not a research, arts, student or social-service call a shop cannot use;
 * - for federal rows, says something about business in its own words.
 */
export type SiteGrantDbRow = SiteGrantRow & {
  last_synced_at?: string | null;
};

const BUSINESS_ENTITY = /\b(?:for_profit|for-profit|for profit|small[_ ]business)\b/iu;

/**
 * Federal bulk rows come from every agency. Most are health or research
 * calls that only name a business as a technically eligible applicant. A
 * public small-business directory keeps the ones that speak to business.
 */
const FEDERAL_BUSINESS_SIGNAL =
  /\b(?:small business(?:es)?|small-business|entrepreneur\w*|startups?|start-ups?|SBIR|STTR|manufactur\w*|main street|storefront|fa[çc]ade|for-profit|commercial fishing|export\w*|tourism|retail|restaurants?)\b/iu;

function entityAllowsBusiness(grant: UnifiedGrant): boolean {
  const types = (grant.eligibleEntityTypes ?? []).map((value) => String(value).toLowerCase());
  if (types.length === 0) return true;
  return types.some((value) => BUSINESS_ENTITY.test(value));
}

function regionForGrant(grant: UnifiedGrant): PreviewRegion {
  const scope = grant.geographicScope;
  if (!scope) return { scope: "unstated", states: [] };
  return regionFromScope(scope.level, scope.allowedStates);
}

function eligibilityFor(grant: UnifiedGrant): string {
  const types = (grant.eligibleEntityTypes ?? []).map((value) => String(value).toLowerCase());
  const business = types.some((value) => BUSINESS_ENTITY.test(value));
  const nonprofit = types.some((value) => /nonprofit|non-profit/.test(value));
  if (business && nonprofit) return "Open to for-profit small businesses and nonprofits.";
  if (business) return "Open to for-profit small businesses.";
  return "Check the funder page for who may apply.";
}

function toPreviewProgram(
  row: SiteGrantDbRow,
  grant: UnifiedGrant,
  today: string,
  now?: Date,
  resolved?: ReturnType<typeof resolveDeadlineDetail>,
): PreviewProgram {
  const region: PreviewRegion = regionForGrant(grant);
  const close = grant.closeDate ? grant.closeDate.slice(0, 10) : null;
  const deadlineDetail =
    resolved ??
    resolveDeadlineDetail({
      text: grant.deadline,
      closeDate: close,
      stored: grant.deadlineDetail,
      today,
      now,
    });
  const sourceUrl =
    grant.sourceUrl ||
    grant.sourceSolicitationUrl ||
    row.source_solicitation_url ||
    row.guidelines_url ||
    grant.officialApplicationUrl ||
    grant.directApplyUrl ||
    row.portal_url ||
    null;
  const applyUrl = grant.directApplyUrl || row.portal_url || null;
  const checkedOn = row.last_synced_at ? row.last_synced_at.slice(0, 10) : null;
  const funderIdentity = resolveFunderIdentity({
    name: grant.funderName || row.funder_name || row.funder || "",
    text: [grant.summaryText ?? "", ...(grant.prerequisites ?? [])].filter(Boolean).join("\n"),
    funderType: grant.funderType,
    tier: grant.grantTier ?? (grant.poolTier === "foundation" ? "Foundation" : null),
    pageUrl: sourceUrl || applyUrl,
    siteName: grant.funderName || row.funder_name || row.funder || undefined,
    stored: grant.funderIdentity,
  });
  return {
    id: grant.id,
    title: decodePreviewText(grant.title),
    funder_name: grant.funderName || row.funder_name || row.funder || "Funder not stated",
    funder: grant.funderName || row.funder || "Funder not stated",
    funder_identity: hasFunderIdentity(funderIdentity) ? funderIdentity : null,
    amount_max: grant.awardCeiling > 0 ? grant.awardCeiling : null,
    close_date: close,
    is_rolling: grant.isRolling === true,
    states: region.scope === "state" || region.scope === "states" ? region.states : [],
    scope_stated: grant.geographicScope !== undefined,
    region,
    summary_text: grant.summaryText ?? "",
    deadline_text: grant.deadline ?? row.deadline ?? null,
    deadline_detail: hasDeadlineDetail(deadlineDetail) ? deadlineDetail : null,
    origin: "live",
    keywords: grant.industryTags ?? [],
    source_url: sourceUrl,
    checked_on: checkedOn,
    eligibility_line: eligibilityFor(grant),
    eligible_entity_types: grant.eligibleEntityTypes ?? [],
    set_asides: grant.demographicSetAsides ?? [],
    demographic_match: grant.demographicMatch ?? "any",
    match_required: row.cost_sharing_required ?? null,
    documents: (row.required_documents ?? []).filter(Boolean),
    rubric_criteria: normalizePreviewCriteria(row.rubric_criteria),
    apply_url: applyUrl,
    minMonthsInBusiness: grant.minMonthsInBusiness ?? null,
    award_count: grant.awardCount ?? null,
    applicant_count: grant.historicalApplicantCount ?? null,
    minAge: grant.minAge ?? null,
    maxAge: grant.maxAge ?? null,
    maxAnnualRevenue: grant.maxAnnualRevenue ?? null,
    minEmployees: grant.minEmployees ?? null,
    maxEmployees: grant.maxEmployees ?? null,
    maxYearsInBusiness: grant.maxYearsInBusiness ?? null,
    eligible_industries: grant.eligibleIndustries ?? [],
    excluded_industries: grant.excludedIndustries ?? [],
    required_licenses: grant.requiredLicenses ?? [],
    stage_tags: grant.stageTags ?? [],
    openDate: grant.openDate ?? null,
    ...(grant.geographicScope?.allowedCities?.length
      ? { cities: grant.geographicScope.allowedCities }
      : {}),
    ...(grant.geographicScope?.allowedCounties?.length
      ? { counties: grant.geographicScope.allowedCounties }
      : {}),
  };
}

export function livePublicDirectoryRows(
  siteRows: readonly SiteGrantDbRow[],
  today = new Date().toISOString().slice(0, 10),
  now = new Date(),
): { rows: PreviewProgram[]; newestSync: string | null } {
  const syncById = new Map<string, string>();
  for (const row of siteRows) {
    const synced = row.last_synced_at?.slice(0, 10);
    if (row.id && synced) syncById.set(row.id, synced);
  }
  // The shared feed mapping drops junk, historical spend, loans and duplicate
  // listings before any row can become a public card.
  const mapped = mapSiteGrantsForFeed(siteRows as unknown as SiteGrantRow[]);
  const rows: PreviewProgram[] = [];
  for (const grant of mapped) {
    if (grant.directoryOnly === true) continue;
    if (!isFreeToEnter(grant)) continue;
    if (!isBusinessPreviewProgram({ title: grant.title, funder_name: grant.funderName })) continue;
    if (!entityAllowsBusiness(grant)) continue;
    if (!(grant.awardCeiling > 0)) continue;
    if (!isUnifiedGrantOpen(grant, now)) continue;
    // A public card states a current window or a rolling intake. A row with no
    // date at all is left for the signed-in feed to check.
    const closeDay = grant.closeDate ? grant.closeDate.slice(0, 10) : null;
    const detail = resolveDeadlineDetail({
      text: grant.deadline,
      closeDate: closeDay,
      stored: grant.deadlineDetail,
      today,
      now,
    });
    const hasRecurring = Boolean(detail.cadence && detail.nextExpectedDate);
    const localToday = deadlineLocalDate(detail, now) ?? today;
    const hasWindow =
      (closeDay !== null && closeDay >= localToday) || grant.isRolling === true || hasRecurring;
    if (!hasWindow) continue;
    const isFederal = grant.grantTier === "Federal";
    if (isFederal) {
      if (isUnusableFederalNotice(grant.title, grant.summaryText ?? "")) continue;
      if (!FEDERAL_BUSINESS_SIGNAL.test(`${grant.title} ${grant.summaryText ?? ""}`)) continue;
    }
    const row =
      siteRows.find((item) => item.id === grant.id) ?? ({ id: grant.id } as SiteGrantDbRow);
    const preview = applyOpportunityAudit(
      toPreviewProgram(row, grant, today, now, detail),
      localToday,
      grant.status,
    );
    if (!isConfirmedOpenOpportunity(preview)) continue;
    rows.push(preview);
  }
  const newestSync =
    [...syncById.values()].sort((left, right) => right.localeCompare(left))[0] ?? null;
  return { rows, newestSync };
}

/** Mix live rows with the checked directory, keeping one card per program. */
export function mergePublicDirectory(
  liveRows: readonly PreviewProgram[],
  curatedRows: readonly PreviewProgram[],
): PreviewProgram[] {
  // Live rows come first so a checked directory duplicate yields to them.
  return dedupePreviewRows([...liveRows, ...curatedRows]).filter(
    (row) => !removedGrantIds.has(row.id),
  );
}
