import type { SiteGrantDbRow } from "./live-public-directory";

/**
 * Reads the merged site_grants rows the public directory needs, for the
 * snapshot generator only. The same page and column list the old runtime
 * reader used are kept so the generated rows match what the site served.
 */
export const SITE_GRANT_PAGE_SIZE = 400;
export const SITE_GRANT_MAX_ROWS = 2400;

/** The site_grants columns the public preview, hubs and state map read. */
export const SITE_GRANT_COLUMNS = [
  "id",
  "source_system",
  "source_external_id",
  "funder",
  "funder_name",
  "funder_type",
  "pool_tier",
  "grant_tier",
  "title",
  "amount_min",
  "amount_max",
  "award_floor",
  "award_ceiling",
  "min_months_in_business",
  "eligible_states",
  "states",
  "stage_tags",
  "demographic_tags",
  "required_documents",
  "rubric_criteria",
  "requires_strict_demographic",
  "status",
  "application_time_minutes",
  "deadline",
  "open_date",
  "close_date",
  "is_rolling",
  "cost_sharing_required",
  "cost_sharing_percentage",
  "eligible_entity_types",
  "demographic_set_asides",
  "geographic_restriction",
  "geographic_scope",
  "application_method",
  "direct_apply_url",
  "official_application_url",
  "portal_url",
  "source_solicitation_url",
  "guidelines_url",
  "is_free_to_apply",
  "directory_only",
  "summary_text",
  "prerequisites",
  "last_synced_at",
].join(",");

export type SiteGrantSourceOptions = {
  supabaseUrl: string;
  serviceRoleKey: string;
  table?: string;
  fetchImpl?: typeof fetch;
  maxRows?: number;
  pageSize?: number;
};

function cleanSupabaseUrl(value: string): string {
  return value.trim().replace(/\/+$/u, "");
}

/**
 * Fetch rows from Supabase with keyset pagination (`id > lastId`, ordered by
 * id). Throws on an HTTP error; the caller decides whether a partial run is
 * safe. No key is written to logs.
 */
export async function fetchSiteGrantRows(
  options: SiteGrantSourceOptions,
): Promise<SiteGrantDbRow[]> {
  const base = cleanSupabaseUrl(options.supabaseUrl);
  if (!base) throw new Error("SUPABASE_URL is empty.");
  const key = options.serviceRoleKey.trim();
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is empty.");
  const table = options.table ?? "site_grants";
  const maxRows = options.maxRows ?? SITE_GRANT_MAX_ROWS;
  const pageSize = Math.min(options.pageSize ?? SITE_GRANT_PAGE_SIZE, maxRows);
  const fetchImpl = options.fetchImpl ?? fetch;

  const rows: SiteGrantDbRow[] = [];
  let lastId = "";
  while (rows.length < maxRows) {
    const limit = Math.min(pageSize, maxRows - rows.length);
    const params = new URLSearchParams();
    params.set("select", SITE_GRANT_COLUMNS);
    params.set("order", "id.asc");
    params.set("limit", String(limit));
    if (lastId) params.set("id", `gt.${lastId}`);
    const response = await fetchImpl(`${base}/rest/v1/${table}?${params.toString()}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
      },
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`site_grants read failed (${response.status}): ${body.slice(0, 200)}`);
    }
    const page = (await response.json()) as unknown;
    if (!Array.isArray(page)) throw new Error("site_grants read returned a non-array body.");
    const batch = page.filter(
      (row): row is SiteGrantDbRow =>
        typeof row === "object" &&
        row !== null &&
        typeof (row as { id?: unknown }).id === "string",
    );
    rows.push(...batch);
    if (batch.length < limit) break;
    const nextLast = batch[batch.length - 1]?.id ?? "";
    if (!nextLast || nextLast === lastId) break;
    lastId = nextLast;
  }
  return rows;
}
