import { createServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { directoryPreviewPrograms, directoryUpdatedAt } from "@/lib/grants/directory";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";
import {
  livePublicDirectoryRows,
  mergePublicDirectory,
  type SiteGrantDbRow,
} from "@/lib/grants/live-public-directory";

/**
 * The public grant directory as it stands right now.
 *
 * It combines the checked directory file with open rows from the shared
 * `site_grants` table, which GitHub Actions refreshes several times a day.
 * A short cache keeps the database read off every page view while still letting
 * the count move up and down during the day. If the database is slow or down,
 * the checked directory still renders.
 */
export type PublicDirectory = {
  rows: PreviewProgram[];
  /** Newest date any source was checked, as YYYY-MM-DD. */
  checkedDate: string;
  /** True when the live table was read for this response. */
  live: boolean;
};

const CACHE_MS = 30 * 60 * 1000;
const PAGE_SIZE = 400;
const MAX_ROWS = 2400;

const SITE_GRANT_COLUMNS = [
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
  "is_free_to_apply",
  "directory_only",
  "summary_text",
  "prerequisites",
  "last_synced_at",
].join(",");

type SiteGrantQuery = {
  select(columns: string): SiteGrantQuery;
  order(column: string, options: { ascending: boolean }): SiteGrantQuery;
  limit(count: number): SiteGrantQuery;
  gt(column: string, value: string): SiteGrantQuery;
  then<TResult>(
    onfulfilled: (value: {
      data: SiteGrantDbRow[] | null;
      error: { message: string } | null;
    }) => TResult,
  ): Promise<TResult>;
};

async function readSiteGrantRows(): Promise<SiteGrantDbRow[]> {
  const rows: SiteGrantDbRow[] = [];
  let lastId = "";
  const table = supabase.from("site_grants") as unknown as SiteGrantQuery;
  while (rows.length < MAX_ROWS) {
    let query = table.select(SITE_GRANT_COLUMNS).order("id", { ascending: true }).limit(PAGE_SIZE);
    if (lastId) query = query.gt("id", lastId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    lastId = page[page.length - 1]?.id ?? "";
    if (!lastId) break;
  }
  return rows;
}

let cache: { day: string; expiresAt: number; value: PublicDirectory } | undefined;

export const getPublicDirectory = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicDirectory> => {
    const today = new Date().toISOString().slice(0, 10);
    if (cache && cache.day === today && cache.expiresAt > Date.now()) return cache.value;
    const checkedFallback = directoryUpdatedAt.slice(0, 10);
    let liveRows: PreviewProgram[] = [];
    let newestSync: string | null = null;
    let live = false;
    try {
      const siteRows = await readSiteGrantRows();
      const result = livePublicDirectoryRows(siteRows, today);
      liveRows = result.rows;
      newestSync = result.newestSync;
      live = true;
    } catch {
      // The checked directory below still gives a useful page.
    }
    const rows = mergePublicDirectory(liveRows, directoryPreviewPrograms(today));
    const checkedDate = newestSync && newestSync > checkedFallback ? newestSync : checkedFallback;
    const value: PublicDirectory = { rows, checkedDate, live };
    cache = { day: today, expiresAt: Date.now() + CACHE_MS, value };
    return value;
  },
);
