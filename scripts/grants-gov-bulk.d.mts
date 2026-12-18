export type GrantsGovRecord = {
  id: string;
  title: string;
  number: string;
  agency: string;
  agencyCode: string;
  summary: string;
  postingDate: string;
  closingDate: string;
  archiveDate: string;
  awardFloor: number;
  awardCeiling: number;
  instrument: string;
  eligibleCodes: string[];
  categories: string[];
};

export function parseRecord(block: string): GrantsGovRecord | null;
export function parseBulkXml(xml: string): GrantsGovRecord[];
export function isSmallBusinessOpportunity(record: GrantsGovRecord, today?: string): boolean;
export type SiteGrantRow = {
  id: string;
  pool_tier: string;
  grant_tier: string;
  title: string;
  funder_name: string;
  funder_type: string;
  award_floor: number;
  award_ceiling: number;
  min_months_in_business: number | null;
  eligible_states: string[];
  application_time_minutes: number;
  deadline: string;
  open_date: string | null;
  close_date: string | null;
  is_rolling: boolean;
  cost_sharing_required: boolean;
  cost_sharing_percentage: number | null;
  eligible_entity_types: string[];
  demographic_set_asides: string[];
  geographic_restriction: string;
  geographic_scope: {
    level: string;
    allowedStates: string[];
    allowedCities?: string[];
    allowedCounties?: string[];
  };
  application_method: string;
  direct_apply_url: string;
  official_application_url: string;
  portal_url: string;
  source_solicitation_url: string;
  is_free_to_apply: boolean;
  directory_only: boolean;
  summary_text: string;
  prerequisites: string[];
  source_system: string;
  source_external_id: string;
  last_synced_at: string;
  updated_at: string;
};

export function toSiteGrant(record: GrantsGovRecord, now?: string): SiteGrantRow;
export function staleGrantIds(existingIds: string[], keptIds: string[]): string[];
export function run(options?: {
  env?: Record<string, string | undefined>;
  now?: Date;
}): Promise<{ parsed: number; kept: number; written: number; pruned: number }>;
