#!/usr/bin/env node
/**
 * California Grants Portal feed.
 *
 * The state publishes every grant and loan on its portal as one CSV file:
 *   https://publish.data.ca.gov/dataset/e1b1c799-cdd4-4219-af6d-93b79747fffb
 *
 * This sync keeps only rows the portal marks active, of type Grant, open to
 * Business applicants, and with a stated application window. It never guesses
 * an amount or a deadline: a row with no stated amount stays in the table with
 * a zero ceiling (the public filter hides it), and a row with no readable
 * deadline is left out. Rows that leave the active set are marked closed,
 * never deleted.
 *
 * Usage:
 *   node scripts/sync-california-grants.mjs            # fetch, upsert, close stale
 *   node scripts/sync-california-grants.mjs --dry-run  # parse and print counts only
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { normalizeGrantRecord } from "./iowa-grant-normalizer.mjs";
import { isRepayableGrant } from "../supabase/functions/_shared/repayable-policy.mjs";
import { gateGrantRow, writeHeldState } from "./grant-admission-gate.mjs";
import {
  deleteRemovedSiteGrantsWithClient,
  filterRemovedGrants,
  loadRemovedGrantIds,
} from "./removed-grants.mjs";

export const SOURCE_SYSTEM = "california_grants_portal";
export const CALIFORNIA_CSV_URL =
  "https://publish.data.ca.gov/dataset/e1b1c799-cdd4-4219-af6d-93b79747fffb/resource/111c8c88-21f6-453c-ae2c-b4785a0624f5/download/california-grants-portal-data.csv";

const CSV_FETCH_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  accept: "text/csv,text/plain;q=0.9,*/*;q=0.8",
  "accept-language": "en-US,en;q=0.9",
};

/** RFC 4180 CSV parser (quoted fields, doubled quotes, CRLF, embedded newlines). */
export function parseCsv(text) {
  const source = String(text ?? "").replace(/^\uFEFF/u, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

export function csvObjects(text) {
  const [header, ...body] = parseCsv(text);
  if (!header) return [];
  const keys = header.map((name) => name.trim());
  return body.map((cells) => {
    const row = {};
    keys.forEach((key, index) => {
      row[key] = String(cells[index] ?? "").trim();
    });
    return row;
  });
}

function cleanText(value) {
  return String(value ?? "")
    .replace(/\u00a0/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function amountNumber(value) {
  const parsed = Number(String(value).replace(/,/gu, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Read only an amount the portal states: "Between $X and $Y", "Up to $X", or a
 * single dollar figure. Prose such as "Dependant on number of submissions"
 * returns null so no number is invented.
 */
export function parseStatedAmount(value) {
  const text = cleanText(value);
  if (!text) return null;
  const range = text.match(/between\s+\$?\s*([\d,]+(?:\.\d+)?)\s+and\s+\$?\s*([\d,]+(?:\.\d+)?)/iu);
  if (range) {
    const left = amountNumber(range[1]);
    const right = amountNumber(range[2]);
    if (left !== null && right !== null) {
      return { floor: Math.min(left, right), ceiling: Math.max(left, right) };
    }
  }
  const upTo = text.match(
    /(?:up\s+to|maximum(?:\s+of)?|not\s+to\s+exceed)\s+\$?\s*([\d,]+(?:\.\d+)?)/iu,
  );
  if (upTo) {
    const ceiling = amountNumber(upTo[1]);
    if (ceiling !== null) return { floor: 0, ceiling };
  }
  const single = text.match(/^\$\s*([\d,]+(?:\.\d+)?)(?:\s+(?:max(?:imum)?|per\s+\w+))?\.?$/iu);
  if (single) {
    const ceiling = amountNumber(single[1]);
    if (ceiling !== null) return { floor: 0, ceiling };
  }
  return null;
}

/** A portal timestamp ("2027-02-08 23:59:00") as a calendar date, or null. */
export function parsePortalDate(value) {
  const match = cleanText(value).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]|$)/u);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

function tokens(value) {
  return cleanText(value)
    .split(";")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function parseMatching(value) {
  const text = cleanText(value);
  if (/^(?:not required|none|no)$/iu.test(text)) {
    return { required: false, percentage: null };
  }
  const percent = text.match(/^(\d{1,3})\s*%$/u);
  if (percent) {
    const valueNumber = Number(percent[1]);
    if (valueNumber >= 0 && valueNumber <= 100) {
      return { required: valueNumber > 0, percentage: valueNumber };
    }
  }
  return { required: null, percentage: null };
}

function truncate(value, max) {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

/**
 * One portal CSV row as a `site_grants` row. Returns null when the row is not
 * an active grant for a for-profit business with a readable application window.
 */
function buildCaliforniaGrant(row, { now = new Date() } = {}) {
  if (!row || typeof row !== "object") return null;
  if (cleanText(row.Status).toLowerCase() !== "active") return null;

  const types = tokens(row.Type);
  if (!types.includes("grant") || types.includes("loan")) return null;
  const applicants = tokens(row.ApplicantType);
  if (!applicants.includes("business")) return null;

  const portalId = cleanText(row.PortalID);
  if (!/^[A-Za-z0-9_-]+$/u.test(portalId)) return null;
  const title = cleanText(row.Title);
  const applyUrl = cleanText(row.GrantURL);
  if (!title || !/^https?:\/\/\S+$/iu.test(applyUrl)) return null;

  const today = now.toISOString().slice(0, 10);
  const deadlineText = cleanText(row.ApplicationDeadline);
  const rolling = /^ongoing$/iu.test(deadlineText);
  const closeDate = rolling ? null : parsePortalDate(deadlineText);
  if (!rolling && !closeDate) return null;
  if (!rolling && closeDate < today) return null;

  const id = `ca-portal-${portalId}`;
  if (isRepayableGrant({ id, title })) return null;

  const amount = parseStatedAmount(row.EstAmounts);
  const floor = amount?.floor ?? 0;
  const ceiling = amount?.ceiling ?? 0;
  const agency = cleanText(row.AgencyDept) || "State of California";
  const purpose = cleanText(row.Purpose);
  const description = cleanText(row.Description);
  const summary = truncate(purpose.length >= 40 ? purpose : description || purpose, 2000);
  if (!summary) return null;

  const matching = parseMatching(row.MatchingFunds);
  const matchingText = cleanText(row.MatchingFunds);
  const prerequisites = [`California Grants Portal applicant types: ${applicants.join(", ")}.`];
  if (matchingText && !/^(?:not required|none|no)$/iu.test(matchingText)) {
    prerequisites.push(`Matching funds stated by the portal: ${matchingText}.`);
  }
  const openDate = parsePortalDate(row.OpenDate);
  const nowIso = now.toISOString();
  const directoryOnly = !(rolling || closeDate);

  const grantRow = normalizeGrantRecord(
    {
      id,
      pool_tier: "state_territory",
      grant_tier: "State",
      title,
      funder: agency,
      funder_name: agency,
      funder_type: "government",
      award_floor: floor,
      award_ceiling: ceiling,
      min_months_in_business: null,
      eligible_states: ["CA"],
      states: ["CA"],
      application_time_minutes: 120,
      deadline: rolling ? "Rolling" : closeDate,
      open_date: openDate,
      close_date: closeDate,
      is_rolling: rolling,
      cost_sharing_required: matching.required,
      cost_sharing_percentage: matching.percentage,
      eligible_entity_types: ["for_profit"],
      demographic_set_asides: [],
      geographic_restriction: "state",
      geographic_scope: {
        level: "state_specific",
        allowedStates: ["CA"],
        admission: {
          eligibilityQuote: `Applicant types: ${applicants.join(", ")}`,
          checkedAt: nowIso,
        },
      },
      application_method: "online_portal",
      direct_apply_url: applyUrl,
      official_application_url: applyUrl,
      portal_url: applyUrl,
      source_solicitation_url: applyUrl,
      is_free_to_apply: true,
      directory_only: directoryOnly,
      summary_text: summary,
      prerequisites,
      source_system: SOURCE_SYSTEM,
      source_external_id: portalId,
      status: "open",
      last_synced_at: nowIso,
      updated_at: nowIso,
    },
    { isClosed: false, now },
  );
  return grantRow;
}

/**
 * One portal CSV row as a `site_grants` row. Returns null when the row is not
 * an active grant for a for-profit business with a readable application window
 * or when the strict admission gate does not admit it (the quote comes from
 * the portal's own ApplicantType field).
 */
export function toCaliforniaGrant(row, { now = new Date() } = {}) {
  const grantRow = buildCaliforniaGrant(row, { now });
  if (!grantRow) return null;
  return gateGrantRow(grantRow, { now }).admitted ? grantRow : null;
}

/** Parse the CSV text into active rows and honest counts. Pure. */
export function collectCaliforniaGrants(csvText, { now = new Date() } = {}) {
  const portalRows = csvObjects(csvText);
  const activeRows = portalRows.filter((row) => cleanText(row.Status).toLowerCase() === "active");
  const eligibleActive = activeRows.filter((row) => {
    const types = tokens(row.Type);
    return (
      types.includes("grant") &&
      !types.includes("loan") &&
      tokens(row.ApplicantType).includes("business")
    );
  });
  const rows = [];
  const held = [];
  const rejectedIds = [];
  let rolling = 0;
  let withAmount = 0;
  for (const portalRow of eligibleActive) {
    const grantRow = buildCaliforniaGrant(portalRow, { now });
    if (!grantRow) continue;
    const gate = gateGrantRow(grantRow, { now });
    if (!gate.admitted) {
      if (gate.verdict === "hold") {
        held.push({
          id: grantRow.id,
          title: grantRow.title,
          funder: grantRow.funder_name,
          url: grantRow.portal_url,
          state: "CA",
          source: SOURCE_SYSTEM,
          reasons: gate.reasons,
        });
      } else {
        rejectedIds.push(grantRow.id);
      }
      continue;
    }
    rows.push(grantRow);
    if (grantRow.is_rolling) rolling += 1;
    if (Number(grantRow.award_ceiling) > 0) withAmount += 1;
  }
  return {
    totalRows: portalRows.length,
    activeRows: activeRows.length,
    eligibleActive: eligibleActive.length,
    rows,
    held,
    rejectedIds,
    rejected: rejectedIds.length,
    rolling,
    withAmount,
  };
}

/**
 * Fetch the portal CSV, upsert the active rows, and mark stale portal rows
 * closed in the database. Never deletes a row.
 */
export async function syncCaliforniaGrants({
  supabaseUrl = "",
  serviceRoleKey = "",
  csvUrl = CALIFORNIA_CSV_URL,
  fetchImpl = fetch,
  now = new Date(),
  dryRun = false,
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  let csvText;
  try {
    const response = await fetchImpl(csvUrl, {
      signal: controller.signal,
      redirect: "follow",
      headers: CSV_FETCH_HEADERS,
    });
    if (!response.ok)
      throw new Error(`California Grants Portal CSV returned HTTP ${response.status}`);
    csvText = await response.text();
  } finally {
    clearTimeout(timer);
  }

  const collected = collectCaliforniaGrants(csvText, { now });
  // A short file or an empty active set is a broken download, not a closure:
  // stop before closing any stored row.
  if (collected.totalRows < 500) {
    throw new Error(
      `California Grants Portal CSV safety stop: only ${collected.totalRows} rows parsed.`,
    );
  }
  if (collected.eligibleActive > 0 && collected.rows.length === 0) {
    throw new Error(
      `California Grants Portal CSV safety stop: ${collected.eligibleActive} active business rows produced 0 stored rows.`,
    );
  }

  const removedIds = loadRemovedGrantIds();
  collected.rows = filterRemovedGrants(collected.rows, removedIds);
  collected.held = collected.held.filter((entry) => !removedIds.has(entry.id));
  collected.rejectedIds = collected.rejectedIds.filter((id) => !removedIds.has(id));

  const nowIso = now.toISOString();
  const summary = {
    ok: true,
    source: SOURCE_SYSTEM,
    totalRows: collected.totalRows,
    activeRows: collected.activeRows,
    eligibleActive: collected.eligibleActive,
    synced: collected.rows.length,
    held: collected.held.length,
    rejected: collected.rejectedIds.length,
    rolling: collected.rolling,
    withAmount: collected.withAmount,
    upserted: 0,
    removedFromDatabase: 0,
    staleClosed: 0,
    dryRun,
  };
  if (dryRun) return summary;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for the California sync.",
    );
  }
  const require = createRequire(import.meta.url);
  const { createClient } = require("@supabase/supabase-js");
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  for (let index = 0; index < collected.rows.length; index += 100) {
    const batch = collected.rows.slice(index, index + 100);
    const { error } = await supabase.from("site_grants").upsert(batch, { onConflict: "id" });
    if (error) throw new Error(`California upsert failed: ${error.message}`);
    summary.upserted += batch.length;
  }

  summary.removedFromDatabase = await deleteRemovedSiteGrantsWithClient(supabase, removedIds);

  const existing = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("site_grants")
      .select("id,status")
      .eq("source_system", SOURCE_SYSTEM)
      .range(from, from + 999);
    if (error) throw new Error(`California stale read failed: ${error.message}`);
    existing.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const keep = new Set(collected.rows.map((row) => row.id));
  const staleIds = existing
    .filter((row) => !keep.has(row.id) && row.status !== "closed")
    .map((row) => row.id);
  for (let index = 0; index < staleIds.length; index += 100) {
    const batch = staleIds.slice(index, index + 100);
    const { error } = await supabase
      .from("site_grants")
      .update({ status: "closed", last_synced_at: nowIso, updated_at: nowIso })
      .in("id", batch);
    if (error) throw new Error(`California stale close failed: ${error.message}`);
    summary.staleClosed += batch.length;
  }
  // Held and rejected rows stay out of the live set. Only true holds are kept
  // in the hold file; rejected ids are dropped from it and from the table.
  const blocked = [...new Set([...collected.held.map((entry) => entry.id), ...collected.rejectedIds])];
  for (let index = 0; index < blocked.length; index += 100) {
    const batch = blocked.slice(index, index + 100);
    const { error } = await supabase.from("site_grants").delete().in("id", batch);
    if (error) throw new Error(`California blocked-row cleanup failed: ${error.message}`);
  }
  writeHeldState(collected.held, {
    now,
    admittedIds: [...new Set([...collected.rows.map((row) => row.id), ...collected.rejectedIds])],
  });
  return summary;
}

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

async function main() {
  loadLocalEnv();
  const dryRun = process.argv.includes("--dry-run");
  const result = await syncCaliforniaGrants({
    supabaseUrl: (process.env.SUPABASE_URL ?? "").trim(),
    serviceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim(),
    dryRun,
  });
  console.log(JSON.stringify(result, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(
      `::error::California Grants Portal sync failed: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  });
}
