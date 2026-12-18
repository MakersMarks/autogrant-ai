export type FunderSituation = {
  key: string;
  label: string;
  keywords: readonly string[];
  /** Web search phrase used to reach the funders' own pages. */
  search: string;
  /** Phrase federal award descriptions use for this situation. */
  awardKeyword: string;
  /** Phrase the IRS foundation index recognises for this situation. */
  foundationKeyword: string;
  /** Demographic set-aside this situation gates, or null for work topics. */
  tag: string | null;
  /**
   * Domain the web search is scoped to (".org" by default). "any" drops the
   * scope for the city and CDFI hostnames that publish storefront microgrants.
   */
  searchScope?: string;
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

export type FoundationLead = {
  ein: string;
  name: string;
  location: string;
  latestYear: number | null;
  filingType: string;
  url: string;
  totalAssets: number;
};

export type ProgramPageVerdict = {
  ok: boolean;
  reason?: string;
  title?: string;
  snippet?: string;
  /** True when the page carries an application route on its own domain. */
  routeOwn?: boolean;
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

export const SITUATIONS: readonly FunderSituation[];
export const TAG_KEYS: readonly string[];
export const SOURCE_SYSTEMS: { awards: string; foundations: string; web: string };

export function defaultPeriod(now?: Date): { startDate: string; endDate: string };
export function usaspendingRequest(
  situation: FunderSituation,
  period?: { startDate: string; endDate: string },
): { url: string; body: Record<string, unknown> };
export function parseAwardLeads(payload: unknown, limit?: number): AwardLead[];
export function awardLeadToSiteGrant(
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

export function propublicaSearchUrl(situation: FunderSituation): string;
export function foundationNameCandidate(organization: unknown): boolean;
export function isGrantmakingFoundation(payload: unknown): boolean;
export function parseFoundationLead(payload: unknown): FoundationLead | null;
export function foundationLeadToSiteGrant(
  lead: FoundationLead,
  situation: FunderSituation,
  nowIso: string,
): DiscoveredSiteGrantRow | null;

export function parseSearchLinks(
  html: string,
  limit?: number,
): Array<{ url: string; host: string }>;
export function webSearchUrl(situation: FunderSituation): string;
export function isNoiseSearchHost(host: string): boolean;
export function isArticleUrl(url: string): boolean;
export function isJunkProgramPage(url: string | undefined, title?: string): boolean;
export function funderNameFromPage(html: string, host: string): string;
export function hasOwnApplicationRoute(html: string, url: string): boolean;
export function applicationRouteSummary(
  html: string,
  url: string,
): { own: boolean; portal: boolean; distinctDomains: number };
export function programTitleFromPage(html: string): string;
export function verifyProgramPage(
  html: string,
  url?: string,
  nowIso?: string,
): ProgramPageVerdict;
/** A past application date the page prints, as YYYY-MM-DD; null when none. */
export function pastDeadlineFromPage(text: string, nowIso?: string): string | null;
/** A closing date the page labels, as YYYY-MM-DD; null when none or already past. */
export function deadlineFromPage(text: string, nowIso?: string): string | null;
/** An award range the page states; zeroes when the page does not state one. */
export function amountFromPage(text: string): { min: number; max: number };
export function eligibilityFromPage(text: string): string[];
/** A demographic rule the page states, or null. */
export function demographicFromPage(text: string): string | null;
/** True when the page says it costs money to apply. */
export function applicationFeeFromPage(text: string): boolean;
/** Two-letter state codes the page writes as "City, ST" or a full state name. */
export function statesInText(text: string): string[];
/** Where the page says its program applies, from the page or a checked municipal host. */
export function deriveGeographicScope(input: {
  url?: string;
  host?: string;
  title?: string;
  funder?: string;
  text?: string;
}): {
  restriction: "national" | "state" | "county" | "city" | null;
  states: string[];
  scope: {
    level: "national" | "state_specific" | "local_county";
    allowedStates: string[];
    allowedCities?: string[];
    allowedCounties?: string[];
  };
  basis: string;
};
export function programPageToSiteGrant(input: {
  page: string;
  url: string;
  host: string;
  situation: FunderSituation;
  nowIso: string;
}): DiscoveredSiteGrantRow | null;

export function admissionProblem(row: unknown): string | null;
