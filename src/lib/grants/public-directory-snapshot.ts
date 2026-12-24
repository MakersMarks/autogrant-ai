import raw from "@/data/public-directory-snapshot.json";
import type { HubGroup, StateHub } from "@/lib/grants/public-hubs";
import {
  isConfirmedOpenOpportunity,
  type OpportunityStatus,
} from "@/lib/grants/opportunity-status";
import type { PreviewProgram, PreviewRegion } from "@/lib/grants/preview-ranking";
import type {
  PublicDirectorySnapshot,
  SnapshotHubGroup,
  SnapshotHubMeta,
  SnapshotState,
} from "@/lib/grants/public-directory-snapshot.types";

/**
 * The prebuilt public grant directory. Every public grant route reads this
 * static file instead of querying Supabase or running the crawler rules in the
 * Worker, so a request stays far inside Cloudflare's free CPU limit.
 */
export const publicDirectorySnapshot = raw as unknown as PublicDirectorySnapshot;

const DAY_PREFIX = /^(\d{4}-\d{2}-\d{2})/u;

/** Read the YYYY-MM-DD part of a stored date, or null when it has none. */
export function snapshotDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = String(value).trim();
  const match = DAY_PREFIX.exec(text);
  if (!match) return null;
  const day = match[1];
  if (!day) return null;
  return Number.isNaN(Date.parse(`${day}T00:00:00Z`)) ? null : day;
}

export function snapshotTodayNow(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * True when a row that was open on the build day has since passed its stated
 * close date or its next expected date. Rolling rows with no date never expire.
 */
export function isSnapshotRowExpired(
  row: Pick<PreviewProgram, "close_date" | "is_rolling" | "deadline_detail">,
  today: string,
): boolean {
  const close = snapshotDay(row.close_date);
  if (close) return close < today;
  const next = snapshotDay(row.deadline_detail?.nextExpectedDate ?? null);
  if (next) return next < today;
  return false;
}

/** Mark any open row whose date has passed as closed. Never adds a date. */
export function mapExpiredRows(
  rows: readonly PreviewProgram[],
  today: string,
): PreviewProgram[] {
  return rows.map((row) => {
    if (row.opportunity_status !== "open") return row;
    if (!isSnapshotRowExpired(row, today)) return row;
    return {
      ...row,
      opportunity_status: "closed" as OpportunityStatus,
      opportunity_verified: false,
    };
  });
}

let cachedDay: string | null = null;
let cachedRows: PreviewProgram[] = [];
let cachedById = new Map<string, PreviewProgram>();
let cachedHubs: SnapshotHubMeta[] | null = null;
let cachedStateDay: string | null = null;
let cachedStateTiles: SnapshotState[] = [];

/** Snapshot rows with the cheap per-day expiry applied. Cached per day. */
export function snapshotDirectoryRows(today = snapshotTodayNow()): PreviewProgram[] {
  if (cachedDay !== today) {
    cachedRows = mapExpiredRows(publicDirectorySnapshot.rows, today);
    cachedById = new Map(cachedRows.map((row) => [row.id, row]));
    cachedDay = today;
  }
  return cachedRows;
}

function rowMap(today: string): ReadonlyMap<string, PreviewProgram> {
  snapshotDirectoryRows(today);
  return cachedById;
}

function resolveGroups(
  groups: readonly SnapshotHubGroup[],
  today: string,
): HubGroup[] {
  const byId = rowMap(today);
  const resolved: HubGroup[] = [];
  for (const group of groups) {
    const rows: PreviewProgram[] = [];
    for (const id of group.rowIds) {
      const row = byId.get(id);
      if (!row) continue;
      // A row whose stated date passed after the snapshot was built is closed.
      if (isSnapshotRowExpired(row, today)) continue;
      rows.push(row);
    }
    if (!rows.length) continue;
    resolved.push({
      key: group.key,
      heading: group.heading,
      note: group.note,
      rows,
      ...(group.truncated ? { truncated: true } : {}),
    });
  }
  return resolved;
}

/** Published hub headers, in the order the sitemap and index list them. */
export function snapshotHubs(): SnapshotHubMeta[] {
  if (!cachedHubs) cachedHubs = publicDirectorySnapshot.hubs;
  return cachedHubs;
}

/** The stored row region, with the same fallback rule the hub builder uses. */
function snapshotRegion(row: PreviewProgram): PreviewRegion {
  if (row.region) return row.region;
  const scoped = (row.states ?? []).filter((code) => code && code.toUpperCase() !== "ALL");
  if (scoped.length > 1) return { scope: "states", states: scoped };
  if (scoped.length === 1) return { scope: "state", states: scoped };
  return { scope: row.scope_stated === false ? "unstated" : "nationwide", states: [] };
}

/**
 * All 50 state map tiles, with counts recomputed from today's open rows.
 * Stored build-day counts are ignored: when a dated row expires it must leave
 * the tile count, the state page list and the sitemap on the same day.
 */
export function snapshotStates(today = snapshotTodayNow()): SnapshotState[] {
  if (cachedStateDay === today) return cachedStateTiles;
  const scoped = new Map<string, number>();
  let national = 0;
  for (const row of snapshotDirectoryRows(today)) {
    if (!isConfirmedOpenOpportunity(row)) continue;
    const region = snapshotRegion(row);
    if (region.scope === "nationwide") {
      national += 1;
      continue;
    }
    if (region.scope !== "state" && region.scope !== "states") continue;
    for (const code of region.states) scoped.set(code, (scoped.get(code) ?? 0) + 1);
  }
  cachedStateTiles = publicDirectorySnapshot.states.map((state) => {
    const statePrograms = scoped.get(state.code) ?? 0;
    return {
      ...state,
      statePrograms,
      nationalPrograms: national,
      hasPage: statePrograms > 0,
    };
  });
  cachedStateDay = today;
  return cachedStateTiles;
}

/** Hub pages that still have at least one group with rows today. */
export function snapshotPublishedHubs(today = snapshotTodayNow()): SnapshotHubMeta[] {
  return snapshotHubs().filter((hub) => (snapshotHubGroups(hub.slug, today) ?? []).length > 0);
}

/** State hubs that have a public page with its own state rows today. */
export function snapshotStateHubList(today = snapshotTodayNow()): StateHub[] {
  return snapshotStates(today)
    .filter((state) => {
      if (!state.hasPage) return false;
      const groups = snapshotStateGroups(state.code, today) ?? [];
      return groups.some((group) => group.key === "in-state" && group.rows.length > 0);
    })
    .map(({ hasPage: _hasPage, ...state }) => state)
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** The date the directory was last checked, for the page and structured data. */
export function snapshotCheckedDate(): string {
  return publicDirectorySnapshot.checkedDate;
}

/** Normalize a URL slug the same way the state and hub routes always have. */
function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
}

/** A published hub header by slug, or null when the hub has no page. */
export function snapshotHubFor(slug: string): SnapshotHubMeta | null {
  const key = normalizeSlug(slug);
  return snapshotHubs().find((hub) => hub.slug === key) ?? null;
}

/** True when the slug belongs to a real hub, even if it is not published. */
export function snapshotIsKnownHub(slug: string): boolean {
  const key = normalizeSlug(slug);
  return publicDirectorySnapshot.knownHubSlugs.includes(key);
}

/** One of the 50 states by URL slug, or null for an unknown slug. */
export function snapshotStateFor(slug: string): SnapshotState | null {
  const wanted = normalizeSlug(slug);
  return snapshotStates().find((state) => state.slug === wanted) ?? null;
}

/** Groups for one hub page, or null when the hub is not published. */
export function snapshotHubGroups(slug: string, today = snapshotTodayNow()): HubGroup[] | null {
  const groups = publicDirectorySnapshot.hubPages[slug];
  if (!groups) return null;
  return resolveGroups(groups, today);
}

/** Groups for one state page, or null when the state has no page. */
export function snapshotStateGroups(
  code: string,
  today = snapshotTodayNow(),
): HubGroup[] | null {
  const groups = publicDirectorySnapshot.statePages[code.toUpperCase()];
  if (!groups) return null;
  return resolveGroups(groups, today);
}

/** Count of confirmed open rows today. */
export function snapshotOpenCount(today = snapshotTodayNow()): number {
  return snapshotDirectoryRows(today).filter(
    (row) => row.opportunity_status === "open" && row.opportunity_verified === true,
  ).length;
}

/** Data the /grants index needs, in one read. Hub counts follow today's rows. */
export function snapshotIndexData(today = snapshotTodayNow()): {
  hubs: SnapshotHubMeta[];
  states: SnapshotState[];
  checkedDate: string;
  totalOpen: number;
} {
  const hubs: SnapshotHubMeta[] = [];
  for (const hub of snapshotPublishedHubs(today)) {
    const count = (snapshotHubGroups(hub.slug, today) ?? []).reduce(
      (total, group) => total + group.rows.length,
      0,
    );
    if (count > 0) hubs.push({ ...hub, count });
  }
  return {
    hubs,
    states: snapshotStates(today),
    checkedDate: publicDirectorySnapshot.checkedDate,
    totalOpen: snapshotOpenCount(today),
  };
}

/** Every public hub path that still has rows today, for the sitemap. */
export function snapshotHubPaths(today = snapshotTodayNow()): string[] {
  const paths = ["/grants"];
  for (const hub of snapshotHubs()) {
    if ((snapshotHubGroups(hub.slug, today) ?? []).length > 0) {
      paths.push(`/grants/${hub.slug}`);
    }
  }
  for (const state of snapshotStateHubList(today)) {
    paths.push(`/grants/state/${state.slug}`);
  }
  return paths;
}

/** Federal preview rows, with the same cheap expiry check. */
export function snapshotFederalRows(today = snapshotTodayNow()): PreviewProgram[] {
  return publicDirectorySnapshot.federal.rows.filter(
    (row) => !isSnapshotRowExpired(row, today),
  );
}
