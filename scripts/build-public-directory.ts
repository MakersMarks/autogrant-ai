#!/usr/bin/env bun
/**
 * Build the prebuilt public grant directory snapshot.
 *
 * Runs in GitHub Actions after the daily crawlers (and locally with
 * `bun run directory:snapshot`). It reads site_grants once, merges the checked
 * curated directory, builds every public hub and state page as row-id
 * references, fetches the Grants.gov preview, and writes one static JSON file:
 * src/data/public-directory-snapshot.json.
 *
 * The Worker and the browser then read that file only. A request does no
 * database read and runs none of the crawler or ranking rules.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { snapshotContentChanged } from "./grant-lifecycle.mjs";
import { computePublicDirectoryRulesHash } from "./public-directory-rules-hash.mjs";
import { fetchSiteGrantRows } from "../src/lib/grants/public-directory-source.ts";
import { directoryPreviewPrograms, directoryUpdatedAt } from "../src/lib/grants/directory.ts";
import { removedGrantIds } from "../src/lib/grants/merge-sources.ts";
import {
  livePublicDirectoryRows,
  mergePublicDirectory,
} from "../src/lib/grants/live-public-directory.ts";
import {
  PUBLIC_HUBS,
  hubGroups,
  stateHubGroups,
  stateMapData,
  type HubGroup,
} from "../src/lib/grants/public-hubs.ts";
import { countConfirmedOpen } from "../src/lib/grants/opportunity-status.ts";
import { loadFederalPreviewRows } from "../src/lib/grants-gov/federal-preview.ts";
import type { PreviewProgram } from "../src/lib/grants/preview-ranking.ts";
import type {
  PublicDirectorySnapshot,
  SnapshotHubGroup,
  SnapshotHubMeta,
} from "../src/lib/grants/public-directory-snapshot.types.ts";

function argValue(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

function loadLocalEnv(): void {
  if (process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]) return;
  let raw = "";
  try {
    raw = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed
      .slice(0, eq)
      .replace(/^export\s+/u, "")
      .trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

function readPreviousSnapshot(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function readPreviousFederalRows(path: string): PreviewProgram[] {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as {
      federal?: { rows?: unknown };
    };
    return Array.isArray(parsed.federal?.rows) ? (parsed.federal.rows as PreviewProgram[]) : [];
  } catch {
    return [];
  }
}

function toSnapshotGroups(groups: readonly HubGroup[]): SnapshotHubGroup[] {
  return groups.map((group) => ({
    key: group.key,
    heading: group.heading,
    note: group.note,
    rowIds: group.rows.map((row) => row.id),
    ...(group.truncated ? { truncated: true } : {}),
  }));
}

async function main(): Promise<void> {
  const dateArg = argValue("date");
  if (dateArg && !/^\d{4}-\d{2}-\d{2}$/u.test(dateArg)) {
    throw new Error("--date must be YYYY-MM-DD.");
  }
  const now = dateArg ? new Date(`${dateArg}T12:00:00.000Z`) : new Date();
  const today = dateArg ?? now.toISOString().slice(0, 10);
  const outPath = argValue("out")
    ? resolve(process.cwd(), argValue("out") as string)
    : resolve(process.cwd(), "src/data/public-directory-snapshot.json");

  loadLocalEnv();
  const supabaseUrl = (process.env["SUPABASE_URL"] ?? "").trim();
  const serviceRoleKey = (process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required to build the public directory snapshot.",
    );
  }

  console.log(`Reading site_grants for ${today}...`);
  const siteRows = await fetchSiteGrantRows({ supabaseUrl, serviceRoleKey });
  const live = livePublicDirectoryRows(siteRows, today, now);
  const curatedRows = directoryPreviewPrograms(today);
  const rows = mergePublicDirectory(live.rows, curatedRows).filter(
    (row) => !removedGrantIds.has(row.id),
  );
  const fallbackChecked = directoryUpdatedAt.slice(0, 10);
  const checkedDate =
    live.newestSync && live.newestSync > fallbackChecked ? live.newestSync : fallbackChecked;

  const hubs: SnapshotHubMeta[] = [];
  const hubPages: Record<string, SnapshotHubGroup[]> = {};
  for (const hub of PUBLIC_HUBS) {
    const groups = hubGroups(hub, today, rows);
    if (groups.length === 0) continue;
    hubs.push({
      slug: hub.slug,
      kind: hub.kind,
      heading: hub.heading,
      description: hub.description,
      intro: hub.intro,
      count: groups.reduce((total, group) => total + group.rows.length, 0),
    });
    hubPages[hub.slug] = toSnapshotGroups(groups);
  }

  const states = stateMapData(today, rows);
  const statePages: Record<string, SnapshotHubGroup[]> = {};
  // Keep groups for every state that can render today, including states whose
  // page lists only national programs, so direct state URLs behave as before.
  for (const state of states) {
    const groups = stateHubGroups(state.code, today, rows);
    if (groups.length > 0) statePages[state.code] = toSnapshotGroups(groups);
  }
  let federalRows: PreviewProgram[] = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const fetched = await loadFederalPreviewRows(today);
      if (fetched.length > 0) {
        federalRows = fetched;
      } else {
        federalRows = readPreviousFederalRows(outPath);
        console.warn(
          `Federal preview returned no rows; keeping ${federalRows.length} previous federal rows.`,
        );
      }
      break;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt === 2) {
        // A Grants.gov outage must not wipe yesterday's working federal cards.
        federalRows = readPreviousFederalRows(outPath);
        console.warn(
          `Federal preview fetch failed; keeping ${federalRows.length} previous federal rows: ${message}`,
        );
      } else {
        console.warn(`Federal preview fetch failed (attempt ${attempt}); retrying: ${message}`);
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 2000));
      }
    }
  }

  const snapshot: PublicDirectorySnapshot = {
    version: 1,
    generatedAt: new Date().toISOString(),
    today,
    checkedDate,
    rulesHash: computePublicDirectoryRulesHash(),
    liveRows: siteRows.length,
    totalOpen: countConfirmedOpen(rows),
    rows,
    hubs,
    knownHubSlugs: PUBLIC_HUBS.map((hub) => hub.slug),
    hubPages,
    states,
    statePages,
    federal: { rows: federalRows },
  };

  const rowIds = new Set(rows.map((row) => row.id));
  for (const [slug, groups] of Object.entries(hubPages)) {
    for (const group of groups) {
      for (const id of group.rowIds) {
        if (!rowIds.has(id)) throw new Error(`Hub ${slug} references missing row ${id}.`);
      }
    }
  }
  for (const [code, groups] of Object.entries(statePages)) {
    for (const group of groups) {
      for (const id of group.rowIds) {
        if (!rowIds.has(id)) throw new Error(`State ${code} references missing row ${id}.`);
      }
    }
  }

  const previousSnapshot = readPreviousSnapshot(outPath);
  if (!snapshotContentChanged(previousSnapshot, snapshot)) {
    console.log(
      `No public content change; keeping the previous snapshot at ${outPath} (${snapshot.totalOpen} open, ${rows.length} rows).`,
    );
    return;
  }

  const json = `${JSON.stringify(snapshot)}\n`;
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json, "utf8");
  console.log(
    `Wrote ${outPath}: ${rows.length} rows (${live.rows.length} live + ${curatedRows.length} curated), ${snapshot.totalOpen} open, ${hubs.length} hubs, ${Object.keys(statePages).length} state pages, ${federalRows.length} federal, ${siteRows.length} site rows read, ${(json.length / 1024).toFixed(0)} KB.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
