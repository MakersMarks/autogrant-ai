#!/usr/bin/env node
/**
 * Build the weekly grant target list from live supply and founder demand.
 *
 * The list says how many open, actionable, for-profit programs each state with
 * founder demand has, against a target, and where the gaps are. It reads the
 * demand block the weekly learning report saves into the source ledger.
 *
 * Supply means one row a founder could use today: not directory-only, status
 * open, for-profit or small-business eligible, non-dilutive, with a rolling
 * window or a future closing date. State-specific rows count toward their
 * state; national rows count once toward the national target.
 *
 * Usage:
 *   node scripts/build-grant-targets.mjs            # read live rows, write the file
 *   node scripts/build-grant-targets.mjs --dry-run  # print the list, write nothing
 */
import fs from "node:fs";
import path from "node:path";
import { isRepayableGrant } from "../supabase/functions/_shared/repayable-policy.mjs";
import { loadRemovedGrantIds } from "./removed-grants.mjs";
import { readLedger } from "./grant-source-ledger.mjs";
import { writeTrackedSnapshot } from "./tracked-state.mjs";

export const TARGETS_PATH = path.resolve(process.cwd(), ".github/grant-targets.json");
export const MIN_OPEN_FOR_PROFIT_PER_STATE = 10;
export const NATIONAL_OPEN_FOR_PROFIT_TARGET = 15;

const TODAY = () => new Date().toISOString().slice(0, 10);

function clean(value) {
  return String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim();
}

function upperList(value) {
  return Array.isArray(value)
    ? value.map((item) => clean(item).toUpperCase()).filter(Boolean)
    : [];
}

/** The state codes a row applies to, including "ALL" or "NATIONAL" for nationwide rows. */
export function placesOfRow(row) {
  const scope =
    row?.geographic_scope && typeof row.geographic_scope === "object" ? row.geographic_scope : {};
  const allowed = upperList(scope.allowedStates);
  if (allowed.length > 0) return allowed;
  const eligible = upperList(row?.eligible_states);
  if (eligible.length > 0) return eligible;
  return upperList(row?.states);
}

export function isNationalRow(row) {
  const places = placesOfRow(row);
  return (
    places.length === 0 || places.some((place) => place === "ALL" || place === "US" || place === "NATIONAL")
  );
}

/**
 * True for one open, actionable, for-profit program a founder can use today.
 * Matches what the signed-in feed treats as open: status open and a rolling
 * window or a future close date. Directory-only leads never count as supply.
 */
export function isOpenForProfitSupply(row, { today = TODAY() } = {}) {
  if (!row || row.directory_only === true) return false;
  if (String(row?.status ?? "").toLowerCase() !== "open") return false;
  const types = Array.isArray(row?.eligible_entity_types) ? row.eligible_entity_types : [];
  if (!types.some((type) => type === "for_profit" || type === "small_business")) return false;
  if (isRepayableGrant({ id: row.id, title: row.title, summaryText: row.summary_text })) return false;
  if (row.is_rolling === true) return true;
  const close = clean(row.close_date ?? row.deadline).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/u.test(close) && close >= today;
}

function topCounts(value, limit) {
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        item && typeof item === "object"
          ? { key: String(item.key ?? ""), count: Number(item.count) || 0 }
          : { key: String(item ?? ""), count: 0 },
      )
      .filter((item) => item.key)
      .slice(0, limit);
  }
  if (value && typeof value === "object") {
    return Object.entries(value)
      .map(([key, count]) => ({ key, count: Number(count) || 0 }))
      .filter((item) => item.key)
      .sort((left, right) => right.count - left.count || left.key.localeCompare(right.key))
      .slice(0, limit);
  }
  return [];
}

/**
 * Build the target list. Pure: rows, demand and removed ids are passed in.
 */
export function buildGrantTargets({
  now = new Date(),
  rows = [],
  demand = {},
  removedIds = new Set(),
  minimumPerState = MIN_OPEN_FOR_PROFIT_PER_STATE,
  nationalTarget = NATIONAL_OPEN_FOR_PROFIT_TARGET,
} = {}) {
  const today = now.toISOString().slice(0, 10);
  const supply = (Array.isArray(rows) ? rows : []).filter(
    (row) => row && !removedIds.has(String(row.id ?? "")) && isOpenForProfitSupply(row, { today }),
  );

  const stateCounts = {};
  let nationalCurrent = 0;
  let stateSpecificCurrent = 0;
  for (const row of supply) {
    if (isNationalRow(row)) {
      nationalCurrent += 1;
      continue;
    }
    stateSpecificCurrent += 1;
    const codes = [...new Set(placesOfRow(row).filter((place) => /^[A-Z]{2}$/u.test(place)))];
    for (const code of codes) stateCounts[code] = (stateCounts[code] ?? 0) + 1;
  }

  const demandByState = demand?.byState && typeof demand.byState === "object" ? demand.byState : {};
  const states = Object.entries(demandByState)
    .map(([rawCode, rawFounders]) => {
      const code = clean(rawCode).toUpperCase();
      const founders = Math.max(0, Number(rawFounders) || 0);
      if (!/^[A-Z]{2}$/u.test(code) || founders <= 0) return null;
      const current = stateCounts[code] ?? 0;
      const gap = Math.max(0, minimumPerState - current);
      return {
        state: code,
        founders,
        target: minimumPerState,
        current,
        gap,
        met: gap === 0,
        priority: gap * founders,
      };
    })
    .filter(Boolean)
    .sort(
      (left, right) =>
        right.priority - left.priority ||
        right.gap - left.gap ||
        right.founders - left.founders ||
        left.state.localeCompare(right.state),
    );

  const profileCount = Math.max(0, Number(demand?.profileCount) || 0);
  const nationalGap = Math.max(0, nationalTarget - nationalCurrent);
  const gaps = [
    ...(nationalGap > 0
      ? [
          {
            area: "national",
            state: null,
            need: nationalGap,
            founders: profileCount,
            priority: nationalGap * Math.max(1, profileCount),
          },
        ]
      : []),
    ...states
      .filter((state) => state.gap > 0)
      .map((state) => ({
        area: "state",
        state: state.state,
        need: state.gap,
        founders: state.founders,
        priority: state.priority,
      })),
  ].sort(
    (left, right) =>
      right.priority - left.priority ||
      right.need - left.need ||
      String(left.state ?? "").localeCompare(String(right.state ?? "")),
  );

  return {
    version: 1,
    generatedAt: now.toISOString(),
    rules: {
      minimumOpenForProfitPerState: minimumPerState,
      nationalOpenForProfitTarget: nationalTarget,
      supplyDefinition:
        "status open, not directory-only, for-profit or small-business eligible, non-dilutive, rolling or future close date",
    },
    demand: {
      profileCount,
      byState: demandByState,
      bySector: demand?.bySector && typeof demand.bySector === "object" ? demand.bySector : {},
      topFundingPurposes: topCounts(demand?.topFundingPurposes, 10).map((item) => item.key),
    },
    supply: {
      openForProfit: supply.length,
      stateSpecificOpenForProfit: stateSpecificCurrent,
      nationalOpenForProfit: nationalCurrent,
      statesWithSupply: Object.keys(stateCounts).sort(),
    },
    national: {
      target: nationalTarget,
      current: nationalCurrent,
      gap: nationalGap,
      met: nationalGap === 0,
    },
    states,
    coverage: {
      statesWithDemand: states.length,
      statesMet: states.filter((state) => state.met).length,
      statesInGap: states.filter((state) => !state.met).length,
    },
    gaps,
  };
}

const TARGET_COLUMNS =
  "id,title,status,close_date,deadline,is_rolling,directory_only,eligible_entity_types,eligible_states,geographic_scope,source_system";

function loadLocalEnv() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  let raw = "";
  try {
    raw = fs.readFileSync(path.resolve(process.cwd(), ".env.local"), "utf8");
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

async function fetchSiteGrantRows(url, key) {
  const rows = [];
  for (let offset = 0; offset < 10_000; offset += 300) {
    const response = await fetch(
      `${url}/rest/v1/site_grants?select=${encodeURIComponent(TARGET_COLUMNS)}&order=id.asc&limit=300&offset=${offset}`,
      {
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          "range-unit": "items",
        },
      },
    );
    if (!response.ok) throw new Error(`site_grants read failed: HTTP ${response.status}`);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error("site_grants read returned a non-list payload");
    rows.push(...page);
    if (page.length < 300) break;
  }
  return rows;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  loadLocalEnv();
  const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/u, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) {
    console.log(JSON.stringify({ ok: true, targetsSkipped: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set" }));
    return;
  }
  const now = new Date();
  const rows = await fetchSiteGrantRows(url, key);
  const ledger = readLedger();
  const targets = buildGrantTargets({
    now,
    rows,
    demand: ledger.demand ?? {},
    removedIds: loadRemovedGrantIds(),
  });
  if (dryRun) {
    console.log(JSON.stringify({ ok: true, dryRun: true, targets }, null, 2));
    return;
  }
  const written = writeTrackedSnapshot(TARGETS_PATH, targets);
  console.log(
    JSON.stringify({
      ok: true,
      written,
      supply: targets.supply,
      coverage: targets.coverage,
      national: targets.national,
      states: targets.states,
      gaps: targets.gaps,
    }),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(
      `::error::Grant target list failed: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  });
}
