import type { UnifiedGrant } from "@/lib/grants";
import { isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import { removedGrantIds } from "@/lib/grants/merge-sources";
import {
  extractHardEligibilityLimits,
  hardLimitGrantFields,
  mergeHardLimits,
  normalizeHardLimits,
} from "@/lib/grants/hard-limits";
import { isDraftableGrant } from "@/lib/grants/draftable";
import { resolveAwardOdds } from "@/lib/grants/award-odds";
import { hasDeadlineDetail, resolveDeadlineDetail } from "@/lib/grants/deadline-detail";
import { hasFunderIdentity, resolveFunderIdentity } from "@/lib/grants/funder-identity";
import { listingRequiresPriorFederalAward } from "@/lib/grants/prior-award";
import { federalGeographicScope, mergeGeographicScopes } from "@/lib/grants/federal-geography";
import {
  isArticlePath,
  isHistoricalSpendListing,
  isJunkListingFunder,
  isJunkListingTitle,
  isJunkListingUrl,
} from "@/lib/grants/listing-quality";

export interface SiteGrantRow {
  id: string;
  source_system?: string | null;
  source_external_id?: string | null;
  funder?: string | null;
  pool_tier: UnifiedGrant["poolTier"] | null;
  grant_tier: UnifiedGrant["grantTier"] | null;
  title: string;
  funder_name: string | null;
  funder_type: UnifiedGrant["funderType"] | null;
  amount_min?: number | null;
  amount_max?: number | null;
  award_floor: number | null;
  award_ceiling: number | null;
  min_months_in_business: number | null;
  eligible_states: string[] | null;
  states?: string[] | null;
  stage_tags?: string[] | null;
  demographic_tags?: string[] | null;
  required_documents?: string[] | null;
  /** Published scoring rubric saved by the portal site scan. */
  rubric_criteria?: unknown;
  requires_strict_demographic?: boolean | null;
  /** Present only when the shared table names a Black-women-style all-tags rule. */
  requires_all_demographics?: boolean | null;
  status?: "open" | "closed" | "unknown" | null;
  application_time_minutes: number | null;
  deadline: string | null;
  open_date: string | null;
  close_date: string | null;
  is_rolling: boolean | null;
  cost_sharing_required: boolean | null;
  cost_sharing_percentage: number | null;
  eligible_entity_types: string[] | null;
  demographic_set_asides: string[] | null;
  geographic_restriction: string | null;
  geographic_scope:
    | (UnifiedGrant["geographicScope"] & {
        eligibilityLimits?: unknown;
        competition?: unknown;
        deadlineDetail?: unknown;
        funderIdentity?: unknown;
      })
    | null;
  application_method: string | null;
  direct_apply_url: string | null;
  official_application_url: string | null;
  portal_url: string | null;
  source_solicitation_url: string | null;
  guidelines_url?: string | null;
  is_free_to_apply: boolean | null;
  directory_only: boolean | null;
  summary_text: string | null;
  prerequisites: string[] | null;
  /** Present only if the shared table has been extended with this classification. */
  requires_repayment?: boolean | null;
  is_dilutive?: boolean | null;
}

export function mapSiteGrantToUnified(row: SiteGrantRow): UnifiedGrant {
  const states = row.states?.length
    ? row.states
    : row.eligible_states?.length
      ? row.eligible_states
      : ["ALL"];
  const portalUrl = row.portal_url || row.direct_apply_url || row.official_application_url || "";
  const noticeSourceUrl = row.source_solicitation_url || row.guidelines_url || "";
  const parsedCloseDate = row.close_date ? new Date(row.close_date) : null;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  parsedCloseDate?.setUTCHours(0, 0, 0, 0);
  const expired =
    !!parsedCloseDate && !Number.isNaN(parsedCloseDate.getTime()) && parsedCloseDate < today;
  const statusValue = row.status?.trim().toLowerCase() ?? "";
  const statusClosed = /\b(closed|inactive|expired|archived|ended)\b/.test(statusValue);
  const deadlineClosed = /\b(closed|inactive|expired|archived|ended)\b/i.test(row.deadline ?? "");
  const status =
    statusClosed || expired || deadlineClosed
      ? "closed"
      : row.directory_only
        ? "unknown"
        : statusValue || (row.is_rolling ? "open" : "unknown");

  // A state SBIR/STTR matching grant pays only after a federal award, and a
  // Direct to Phase II topic requires a completed Phase I. The table has no
  // column for that fact, so read it from the title and summary.
  const requiresPriorFederalAward = listingRequiresPriorFederalAward({
    title: row.title,
    summaryText: row.summary_text,
  });

  const setAsides = row.demographic_set_asides ?? [];
  // The shared table has no all-tags column, so the one checked Black women's
  // program would otherwise match a Black man on the Black tag alone. The
  // directory row states this rule; keep it on the database copy too.
  const requiresAllDemographics =
    row.requires_all_demographics === true ||
    (setAsides.includes("african_diaspora") && setAsides.includes("women_owned"));

  // Grants.gov has no state column, so the bulk ingest used to store every
  // federal notice as national. Read the state, county or city the notice's
  // own words name here too, so rows already in the table are always filtered.
  const federalRow =
    row.grant_tier === "Federal" || row.pool_tier === "federal" || row.grant_tier == null;
  const derivedScope = federalRow
    ? federalGeographicScope({
        title: row.title,
        summary: row.summary_text,
        eligibilityNotes: (row.prerequisites ?? []).join(" "),
      })
    : null;
  const storedScope = row.geographic_scope ?? {
    level: "state_specific" as const,
    allowedStates: states,
  };
  const geographicScope = mergeGeographicScopes(storedScope, derivedScope) ?? storedScope;
  const restrictedScopeStates = (geographicScope.allowedStates ?? []).filter(
    (code) => !["ALL", "US", "NATIONAL"].includes(String(code).toUpperCase()),
  );
  const eligibleStates = restrictedScopeStates.length ? restrictedScopeStates : states;

  // Hard eligibility limits. The shared table has no columns for age, revenue,
  // employees, licence rules or industry lists, so the portal scan stores the
  // structured object in geographic_scope. Older rows without it are read again
  // from their own title, summary and prerequisites. Nothing is invented.
  const storedLimits = normalizeHardLimits(row.geographic_scope?.eligibilityLimits);
  const derivedLimits = extractHardEligibilityLimits(
    [row.title, row.summary_text ?? "", ...(row.prerequisites ?? [])].filter(Boolean).join("\n"),
  );
  const limits = mergeHardLimits(derivedLimits, storedLimits);
  const minMonths =
    row.min_months_in_business !== null && row.min_months_in_business !== undefined
      ? row.min_months_in_business
      : limits.minMonthsInBusiness;
  const rowStageTags = row.stage_tags ?? [];
  const genericStageTags =
    rowStageTags.length === 0 || rowStageTags.every((tag) => /^(?:0_plus|all_stages)$/iu.test(tag));
  const stageTags = !genericStageTags
    ? rowStageTags
    : limits.stageTags?.length
      ? limits.stageTags
      : rowStageTags;

  // Award counts and reported applicant counts. Stored scan facts win; older
  // rows are read again from their own title, summary and prerequisites.
  const awardOdds = resolveAwardOdds({
    text: [row.title, row.summary_text ?? "", ...(row.prerequisites ?? [])]
      .filter(Boolean)
      .join("\n"),
    stored: row.geographic_scope?.competition,
  });
  const awardCount = awardOdds.awardCount;
  const applicantCount = awardOdds.applicantCount;
  // Exact time, time zone and repeat cycle. Stored scan facts win; older
  // rows are read again from their deadline text, summary and prerequisites.
  const deadlineDetail = resolveDeadlineDetail({
    text: [row.deadline, row.summary_text ?? "", ...(row.prerequisites ?? [])]
      .filter(Boolean)
      .join("\n"),
    closeDate: row.close_date,
    stored: row.geographic_scope?.deadlineDetail,
  });
  // Funder identity, role and sponsor type. Stored scan facts win; older
  // rows are read again from their funder name, summary and prerequisites.
  const funderIdentity = resolveFunderIdentity({
    name: row.funder || row.funder_name || "",
    text: [row.summary_text ?? "", ...(row.prerequisites ?? [])].filter(Boolean).join("\n"),
    funderType: row.funder_type,
    tier: row.grant_tier,
    pageUrl:
      row.direct_apply_url ||
      row.official_application_url ||
      row.portal_url ||
      row.source_solicitation_url,
    siteName: row.funder || row.funder_name,
    stored: row.geographic_scope?.funderIdentity,
  });

  return {
    id: row.id,
    ...(requiresPriorFederalAward ? { requiresPriorFederalAward: true } : {}),
    poolTier: row.pool_tier ?? "state_territory",
    grantTier: row.grant_tier ?? "State",
    title: row.title,
    funderName: row.funder || row.funder_name || "",
    funderType: row.funder_type ?? "government",
    awardFloor: Number(row.amount_min ?? row.award_floor ?? 0),
    awardCeiling: Number(row.amount_max ?? row.award_ceiling ?? 0),
    ...(minMonths !== undefined ? { minMonthsInBusiness: minMonths } : {}),
    ...(awardCount !== undefined ? { awardCount } : {}),
    ...(applicantCount !== undefined ? { historicalApplicantCount: applicantCount } : {}),
    ...hardLimitGrantFields(limits),
    eligibleStates,
    stageTags,
    demographicTags: row.demographic_tags ?? [],
    requiredDocuments: row.required_documents ?? [],
    requiresStrictDemographic: row.requires_strict_demographic ?? false,
    status,
    ...(row.application_time_minutes !== null
      ? { applicationTimeMinutes: row.application_time_minutes }
      : {}),
    deadline:
      row.deadline ??
      row.close_date?.slice(0, 10) ??
      (row.is_rolling ? "Rolling" : "Check with funder"),
    ...(row.open_date ? { openDate: row.open_date } : {}),
    ...(row.close_date ? { closeDate: row.close_date } : {}),
    ...(hasDeadlineDetail(deadlineDetail) ? { deadlineDetail } : {}),
    ...(hasFunderIdentity(funderIdentity) && funderIdentity ? { funderIdentity } : {}),
    isRolling: row.is_rolling === true,
    costSharingRequired: row.cost_sharing_required ?? false,
    ...(row.cost_sharing_percentage !== null
      ? { costSharingPercentage: row.cost_sharing_percentage }
      : {}),
    eligibleEntityTypes: (row.eligible_entity_types ?? [
      "for_profit",
    ]) as UnifiedGrant["eligibleEntityTypes"],
    demographicSetAsides: setAsides as UnifiedGrant["demographicSetAsides"],
    ...(requiresAllDemographics ? { demographicMatch: "all" as const } : {}),
    // A row that states no geography is left unstated. Defaulting it to "state"
    // made a nationwide foundation look like a state program and put a local
    // reading on a page that never named one.
    ...(derivedScope?.restriction
      ? {
          geographicRestriction: derivedScope.restriction as NonNullable<
            UnifiedGrant["geographicRestriction"]
          >,
        }
      : row.geographic_restriction
        ? {
            geographicRestriction: row.geographic_restriction as NonNullable<
              UnifiedGrant["geographicRestriction"]
            >,
          }
        : {}),
    geographicScope: {
      level: (geographicScope.level ??
        "state_specific") as UnifiedGrant["geographicScope"]["level"],
      ...(geographicScope.allowedStates !== undefined
        ? { allowedStates: geographicScope.allowedStates }
        : {}),
      ...(geographicScope.allowedCities !== undefined
        ? { allowedCities: geographicScope.allowedCities }
        : {}),
      ...(geographicScope.allowedCounties !== undefined
        ? { allowedCounties: geographicScope.allowedCounties }
        : {}),
    },
    applicationMethod: (row.application_method ??
      "online_portal") as UnifiedGrant["applicationMethod"],
    directApplyUrl: row.direct_apply_url || row.official_application_url || portalUrl,
    officialApplicationUrl: row.official_application_url ?? portalUrl,
    ...(portalUrl ? { portalUrl } : {}),
    ...(row.source_solicitation_url ? { sourceSolicitationUrl: row.source_solicitation_url } : {}),
    // The notice page is read first. The apply portal can sit behind a login
    // or a script, so it stays the apply link, not the notice source.
    ...(noticeSourceUrl ? { sourceUrl: noticeSourceUrl } : {}),
    isFreeToApply: row.is_free_to_apply ?? true,
    directoryOnly: row.directory_only ?? false,
    summaryText: row.summary_text ?? "",
    prerequisites: row.prerequisites ?? [],
    ...(row.requires_repayment === true ? { requiresRepayment: true } : {}),
    ...(row.is_dilutive === true ? { isDilutive: true } : {}),
  };
}

const TRACKING_PARAM =
  /^(?:utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|ref|referrer|source|campaign)$/iu;

function normalizedPageKey(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/^www\./u, "");
    const path = url.pathname.replace(/\/+$/u, "").toLowerCase();
    const params = [...url.searchParams.entries()]
      .filter(([name]) => !TRACKING_PARAM.test(name))
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, paramValue]) => `${name}=${paramValue}`);
    return `${host}${path}${params.length ? `?${params.join("&")}` : ""}`;
  } catch {
    return raw.toLowerCase().replace(/\/+$/u, "");
  }
}

function normalizedTitleKey(value: string | null | undefined): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function normalizedListingKey(row: SiteGrantRow): string {
  const titleKey = normalizedTitleKey(row.title);
  if (!titleKey) return "";
  const funderKey = normalizedTitleKey(row.funder || row.funder_name);
  return `${titleKey}|${funderKey}`;
}

/**
 * The one ingestion path from the shared site_grants table into the feed. It
 * filters before the rows can be scored, ranked, directory-listed, or drafted,
 * so an already-synced loan cannot rely on a client-side filter later.
 *
 * Closed award records and IRS 990 rows stay in the table for Funder History
 * research; they are removed here so they never appear as open grants. Junk
 * article and navigation pages are removed too, and two discovery rows that
 * name the same funder page or the same program collapse to one card.
 */
export function mapSiteGrantsForFeed(
  rows: SiteGrantRow[],
  removedIds: ReadonlySet<string> = removedGrantIds,
): UnifiedGrant[] {
  const seenPages = new Set<string>();
  const seenListings = new Set<string>();
  const kept: UnifiedGrant[] = [];

  for (const row of rows) {
    if (row.id && removedIds.has(String(row.id))) continue;
    if (
      isHistoricalSpendListing({
        title: row.title,
        summary: row.summary_text,
        source_system: row.source_system,
      })
    ) {
      continue;
    }
    if (isJunkListingTitle(row.title)) continue;
    if (isJunkListingFunder(row.funder || row.funder_name)) continue;
    const pageUrl =
      row.direct_apply_url ||
      row.official_application_url ||
      row.portal_url ||
      row.source_solicitation_url ||
      "";
    if (pageUrl && isJunkListingUrl(pageUrl)) continue;

    const webDiscovery = String(row.source_system ?? "").toLowerCase() === "web_discovery";
    if (webDiscovery && pageUrl && isArticlePath(pageUrl)) continue;

    const pageKey = normalizedPageKey(pageUrl);
    const listingKey = normalizedListingKey(row);
    if (
      (listingKey && seenListings.has(listingKey)) ||
      (webDiscovery && pageKey && seenPages.has(pageKey))
    ) {
      continue;
    }

    const grant = mapSiteGrantToUnified(row);
    if (!isNonDilutiveGrant(grant) || !isDraftableGrant(grant)) continue;

    if (listingKey) seenListings.add(listingKey);
    if (webDiscovery && pageKey) seenPages.add(pageKey);
    kept.push(grant);
  }
  return kept;
}
