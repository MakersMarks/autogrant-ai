export type FunderSituation = {
  key: string;
  label: string;
  keywords: readonly string[];
  demographicTag: string | null;
};

export type AwardLead = {
  agency: string;
  agencySlug: string;
  awardCount: number;
  totalAwarded: number;
  sampleRecipients: string[];
  latestAwardDate: string | null;
  awardIds: string[];
};

export type DiscoveredSiteGrantRow = {
  id: string;
  pool_tier: string;
  grant_tier: string;
  title: string;
  funder_name: string;
  funder: string;
  funder_type: string;
  award_floor: number;
  award_ceiling: number;
  amount_min: number;
  amount_max: number;
  min_months_in_business: number | null;
  eligible_states: string[];
  states: string[];
  application_time_minutes: number | null;
  deadline: string;
  open_date: string | null;
  close_date: string | null;
  is_rolling: boolean;
  cost_sharing_required: boolean;
  cost_sharing_percentage: number | null;
  eligible_entity_types: string[];
  demographic_set_asides: string[];
  demographic_tags: string[];
  requires_strict_demographic: boolean;
  required_documents: string[];
  stage_tags: string[];
  geographic_restriction: string;
  geographic_scope: { level: string; allowedStates: string[] };
  application_method: string;
  direct_apply_url: string;
  official_application_url: string;
  portal_url: string;
  source_solicitation_url: string;
  is_free_to_apply: boolean;
  directory_only: boolean;
  status: string;
  summary_text: string;
  prerequisites: string[];
  source_system: string;
  source_external_id: string;
  last_synced_at: string;
  updated_at: string;
};

export const SOURCE_SYSTEM: string;
export const SITUATIONS: readonly FunderSituation[];

export function defaultPeriod(now?: Date): { startDate: string; endDate: string };
export function usaspendingRequest(
  situation: FunderSituation,
  period?: { startDate: string; endDate: string },
): { url: string; body: Record<string, unknown> };
export function parseAwardLeads(payload: unknown, limit?: number): AwardLead[];
export function funderLeadToSiteGrant(
  lead: AwardLead,
  situation: FunderSituation,
  nowIso: string,
): DiscoveredSiteGrantRow;
export function buildDiscoveredRows(input: {
  situation: FunderSituation;
  payload: unknown;
  nowIso: string;
  limit?: number;
}): DiscoveredSiteGrantRow[];
