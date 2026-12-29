/**
 * One program, one row.
 *
 * Two crawlers now reach the same funder pages: the local/foundation crawl reads
 * a registry of city and community-foundation program pages every night, and the
 * discovery web pass finds some of those same pages through search. Both wrote a
 * row, so Madison's façade grant or Baltimore's FIG appeared twice in the feed
 * with two different ids.
 *
 * The page is the identity. This pass groups stored rows by the funder page they
 * link to (host + path, with tracking parameters and index filenames normalised
 * away) and keeps one row per page.
 *
 * Rules that keep the pass from doing harm:
 *  - only a *cross-crawler* collision counts, except for the web discovery
 *    pass: one search crawl can write the same page several times, so those
 *    copies collapse to one row. One crawler can otherwise legitimately write
 *    several rows for one page — USAspending agency records are one page for
 *    every situation that agency funded, and they are different programs, not
 *    copies;
 *  - a curated or crawler-owned row never loses to another curated row. If two
 *    such rows collide the group is reported as unresolved instead of deleted;
 *  - only a discovery row can be removed, because the discovery pass rebuilds its
 *    rows from source on the next run. A curated row is never dropped here;
 *  - a homepage is not a program page, so it is never used as a key.
 */
import {
  isArticlePath,
  isJunkProgramPage,
} from "../supabase/functions/_shared/listing-quality.mjs";

export const KEEPER_PRIORITY = Object.freeze({
  // First-party crawls with a hand-verified source list: newest, most specific.
  local_program_crawler: 0,
  community_foundation_crawler: 0,
  national_program_registry: 0,
  // State portals and the curated catalogue: live rows, also not rebuilt hourly.
  state_portal_crawler: 1,
  playwright_script: 1,
  minority_national_curated_registry: 1,
  "grants.gov-bulk": 1,
  // Rebuilt from a public record or a search result on the next run.
  web_discovery: 5,
  usaspending_discovery: 6,
  propublica_foundations: 7,
});

const DEFAULT_PRIORITY = 3;

/** Systems whose rows may be dropped as a duplicate; everything else is kept. */
export const REMOVABLE_SYSTEMS = Object.freeze(
  new Set(["web_discovery", "usaspending_discovery", "propublica_foundations"]),
);

const COLUMNS = [
  "id",
  "title",
  "funder_name",
  "portal_url",
  "source_system",
  "grant_tier",
  "close_date",
].join(",");
const PAGE_SIZE = 500;
const MAX_ROWS = 20_000;

const TRACKING_PARAM =
  /^(?:utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|ref|referrer|source|campaign)$/iu;
const INDEX_FILE = /\/(?:index|default)\.(?:html?|php|aspx?|jsp)$/iu;

/**
 * The funder page a row points at, normalised so two crawlers that found the
 * same page compare equal. Returns "" when the URL is not a program page, so a
 * homepage (shared by every program on a site) can never join a group.
 */
export function funderPageKey(url) {
  let parsed;
  try {
    parsed = new URL(String(url ?? "").trim());
  } catch {
    return "";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
  const host = parsed.hostname.toLowerCase().replace(/^www\./u, "");
  if (!host) return "";
  const path = parsed.pathname.replace(INDEX_FILE, "/").replace(/\/+$/u, "").toLowerCase();
  if (!path) return "";
  const params = [...parsed.searchParams.entries()]
    .filter(([name]) => !TRACKING_PARAM.test(name))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `${name}=${value}`);
  return `${host}${path}${params.length ? `?${params.join("&")}` : ""}`;
}

/**
 * Pages another crawler already owns. Every system that is not rebuilt from
 * source nightly counts, so the discovery pass can skip that page instead of
 * writing a copy this same run's dedupe would delete.
 */
export function ownedFunderPages(rows) {
  const keys = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (isRemovableRow(row)) continue;
    const key = funderPageKey(row?.portal_url);
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * Split discovery candidates into those whose page is already owned and those
 * still worth writing. Pure, so the skip rule is testable without a database.
 */
export function discoveryRowsNotOwned(rows, ownedKeys) {
  const kept = [];
  const skipped = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = funderPageKey(row?.portal_url);
    if (key && ownedKeys?.has?.(key)) skipped.push(row);
    else kept.push(row);
  }
  return { kept, skipped };
}

function priorityOf(row) {
  const system = String(row?.source_system ?? "");
  return Object.hasOwn(KEEPER_PRIORITY, system) ? KEEPER_PRIORITY[system] : DEFAULT_PRIORITY;
}

export function isRemovableRow(row) {
  return REMOVABLE_SYSTEMS.has(String(row?.source_system ?? ""));
}

/**
 * Split stored rows into duplicate groups. Pure, so the keep/drop decision is
 * testable without a database.
 *
 * Returns `{ resolved, unresolved }`:
 *  - resolved: `{ key, keep, drop }` — write down which row survives and which
 *    discovery rows duplicate it;
 *  - unresolved: `{ key, ids }` — a cross-crawler collision where no row may be
 *    removed (two curated rows, or the survivor would be the discovery row). It is
 *    reported for a person to look at rather than guessed at.
 */
export function duplicateGroups(rows) {
  const byKey = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = funderPageKey(row?.portal_url);
    if (!key) continue;
    const bucket = byKey.get(key) ?? [];
    bucket.push(row);
    byKey.set(key, bucket);
  }

  const resolved = [];
  const unresolved = [];
  for (const [key, group] of byKey) {
    if (group.length < 2) continue;
    const systems = new Set(group.map((row) => String(row?.source_system ?? "")));
    const sameWebGroup = systems.size === 1 && systems.has("web_discovery");
    // Same crawler: several situations or programs share one page on purpose.
    if (systems.size < 2 && !sameWebGroup) continue;

    const ordered = [...group].sort(
      (left, right) =>
        priorityOf(left) - priorityOf(right) || String(left?.id).localeCompare(String(right?.id)),
    );
    const keep = ordered[0];
    const drop = ordered
      .slice(1)
      .filter(
        (row) =>
          isRemovableRow(row) &&
          (sameWebGroup || String(row?.source_system ?? "") !== String(keep?.source_system ?? "")),
      );
    if (drop.length === 0) {
      unresolved.push({ key, ids: group.map((row) => row?.id) });
      continue;
    }
    resolved.push({ key, keep, drop });
  }
  return { resolved, unresolved };
}

export async function readGrantRows(supabase) {
  const rows = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    // The bulk Grants.gov catalogue is tens of thousands of rows and is written
    // by one importer, so it can never lose a page to another crawler. Skipping
    // it is what keeps this read bounded; an id-ordered read of the whole table
    // would only ever reach the `grantsgov-*` rows.
    const { data, error } = await supabase
      .from("site_grants")
      .select(COLUMNS)
      .neq("source_system", "grants.gov-bulk")
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Could not read site_grants rows: ${error.message}`);
    const page = Array.isArray(data) ? data : [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

/**
 * Remove stored privacy, sign-in, help and article pages that old crawls saved
 * as grant rows. Only non-bulk rows are read, so the federal extract is never
 * touched. Runs nightly after the crawlers write.
 */
export async function removeJunkPages(supabase, { dryRun = false, sampleSize = 10 } = {}) {
  const rows = await readGrantRows(supabase);
  // Definite junk pages are removed from every crawler. Article paths are
  // removed only for discovery rows that are rebuilt from source: a curated
  // grant can legitimately live under a funder's /news/ or /articles/ section.
  const junk = rows.filter(
    (row) =>
      isJunkProgramPage(row.portal_url, row.title, row.funder_name) ||
      (REMOVABLE_SYSTEMS.has(row.source_system) && isArticlePath(row.portal_url)),
  );
  const junkIds = junk.map((row) => row.id);

  let removed = 0;
  if (!dryRun) {
    for (let index = 0; index < junkIds.length; index += 100) {
      const chunk = junkIds.slice(index, index + 100);
      const { error } = await supabase.from("site_grants").delete().in("id", chunk);
      if (error) throw new Error(`Could not remove junk rows: ${error.message}`);
      removed += chunk.length;
    }
  }

  return {
    scanned: rows.length,
    junk: junkIds.length,
    removed,
    dryRun,
    sample: junk.slice(0, sampleSize).map((row) => ({
      id: row.id,
      title: row.title,
      url: row.portal_url,
    })),
  };
}

/**
 * Keep one row per funder page across crawlers. Deletes only duplicated
 * discovery rows, and never inside a group that has no safe survivor.
 */
export async function dedupeFunderPages(supabase, { dryRun = false, sampleSize = 10 } = {}) {
  const rows = await readGrantRows(supabase);
  const { resolved, unresolved } = duplicateGroups(rows);
  const duplicateIds = resolved.flatMap((group) => group.drop.map((row) => row.id));

  const sample = resolved.slice(0, sampleSize).map((group) => ({
    page: group.key,
    keep: { id: group.keep?.id, system: group.keep?.source_system, title: group.keep?.title },
    drop: group.drop.map((row) => ({ id: row.id, system: row.source_system, title: row.title })),
  }));

  let removed = 0;
  if (!dryRun) {
    for (let index = 0; index < duplicateIds.length; index += 100) {
      const chunk = duplicateIds.slice(index, index + 100);
      const { error } = await supabase.from("site_grants").delete().in("id", chunk);
      if (error) throw new Error(`Could not remove duplicate rows: ${error.message}`);
      removed += chunk.length;
    }
  }

  return {
    scanned: rows.length,
    duplicateGroups: resolved.length,
    duplicates: duplicateIds.length,
    removed,
    unresolved: unresolved.slice(0, sampleSize),
    dryRun,
    sample,
  };
}
