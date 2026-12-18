import type { UnifiedGrant } from "@/lib/grants";
import { isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import { isDraftableGrant } from "@/lib/grants/draftable";
import { listingRequiresPriorFederalAward } from "@/lib/grants/prior-award";

export interface SiteGrantRow {
  id: string;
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
  geographic_scope: UnifiedGrant["geographicScope"] | null;
  application_method: string | null;
  direct_apply_url: string | null;
  official_application_url: string | null;
  portal_url: string | null;
  source_solicitation_url: string | null;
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
    ...(row.min_months_in_business !== null
      ? { minMonthsInBusiness: row.min_months_in_business }
      : {}),
    eligibleStates: states,
    stageTags: row.stage_tags ?? [],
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
    ...(row.geographic_restriction
      ? {
          geographicRestriction: row.geographic_restriction as NonNullable<
            UnifiedGrant["geographicRestriction"]
          >,
        }
      : {}),
    geographicScope: row.geographic_scope ?? {
      level: "state_specific",
      allowedStates: states,
    },
    applicationMethod: (row.application_method ??
      "online_portal") as UnifiedGrant["applicationMethod"],
    directApplyUrl: row.direct_apply_url || row.official_application_url || portalUrl,
    officialApplicationUrl: row.official_application_url ?? portalUrl,
    ...(portalUrl ? { portalUrl } : {}),
    ...(row.source_solicitation_url ? { sourceSolicitationUrl: row.source_solicitation_url } : {}),
    isFreeToApply: row.is_free_to_apply ?? true,
    directoryOnly: row.directory_only ?? false,
    summaryText: row.summary_text ?? "",
    prerequisites: row.prerequisites ?? [],
    ...(row.requires_repayment === true ? { requiresRepayment: true } : {}),
    ...(row.is_dilutive === true ? { isDilutive: true } : {}),
  };
}

/**
 * The one ingestion path from the shared site_grants table into the feed. It
 * filters before the rows can be scored, ranked, directory-listed, or drafted,
 * so an already-synced loan cannot rely on a client-side filter later.
 */
export function mapSiteGrantsForFeed(rows: SiteGrantRow[]): UnifiedGrant[] {
  return rows.map(mapSiteGrantToUnified).filter(isNonDilutiveGrant).filter(isDraftableGrant);
}
