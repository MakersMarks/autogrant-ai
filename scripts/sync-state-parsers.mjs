/**
 * Nightly crawl for the states that publish a machine-readable grant list.
 *
 * Iowa has its own script because it also checks a curated program list against
 * the live pages. This runner covers the states whose parser only needs to read
 * a listing: Tennessee, Minnesota, South Carolina and North Carolina, plus the
 * states whose economic-development program index this reads directly (Oregon,
 * Nebraska, Missouri). Wisconsin's index is client-rendered, so it stays with
 * the hand-checked registry until it publishes HTML this can read.
 *
 * Two rules hold here, because a state page is not an applicant:
 *  - a deadline is stored only when the parser read one from the page;
 *  - a listing the parser reports as closed is stored as closed, and nothing is
 *    ever inferred from a listing merely disappearing from the page.
 *
 * Each state is isolated: one broken parser keeps its previous snapshot rows and
 * cannot empty another state's rows or the whole table.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { deadlineHasPassed, normalizeGrantRecord } from "./iowa-grant-normalizer.mjs";
import { isRepayableGrant } from "../supabase/functions/_shared/repayable-policy.mjs";
import { isSourceDue, readLedger, recordSourceRun, writeLedger } from "./grant-source-ledger.mjs";
import {
  directoryLeadFromHold,
  gateGrantRow,
  quoteSupportsBusiness,
  writeHeldState,
} from "./grant-admission-gate.mjs";
import { writeTrackedSnapshot } from "./tracked-state.mjs";
import {
  deleteRemovedSiteGrantsWithClient,
  filterRemovedGrants,
  loadRemovedGrantIds,
} from "./removed-grants.mjs";

const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");

export const PARSERS = [
  { code: "TN", module: "./state-parsers/tn.mjs" },
  { code: "MN", module: "./state-parsers/mn.mjs" },
  { code: "SC", module: "./state-parsers/sc.mjs" },
  { code: "OR", module: "./state-parsers/or.mjs" },
  { code: "NE", module: "./state-parsers/ne.mjs" },
  { code: "MO", module: "./state-parsers/mo.mjs" },
  { code: "NC", module: "./state-parsers/nc.mjs" },
];

const SNAPSHOT_PATH = path.resolve(process.cwd(), ".github/state-grants-snapshot.json");

function slugify(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

/**
 * One crawled listing as a `site_grants` row. Pure, so the honesty rules
 * (deadline only when read, entity types when the parser states them) are
 * testable without the network.
 */
export function toSiteGrant(listing, state, { now = new Date() } = {}) {
  const nowIso = now.toISOString();
  const code = state.code.toUpperCase();
  const reportedClosed = listing.status === "closed" || listing.isClosed === true;
  const expired =
    typeof listing.closeDate === "string" && deadlineHasPassed(listing.closeDate, now);
  const isClosed = reportedClosed || expired;
  const slug = slugify(listing.externalId || `${listing.title}-${listing.applyUrl}`);

  return normalizeGrantRecord(
    {
      id: `${code.toLowerCase()}-${slug}`,
      pool_tier: "state_territory",
      grant_tier: "State",
      title: listing.title,
      funder_name: listing.agency || state.portalName,
      funder: listing.agency || state.portalName,
      funder_type: "government",
      award_floor: typeof listing.awardFloor === "number" ? listing.awardFloor : 0,
      award_ceiling: typeof listing.awardCeiling === "number" ? listing.awardCeiling : 0,
      min_months_in_business: null,
      eligible_states: [code],
      states: [code],
      application_time_minutes: 120,
      deadline:
        listing.closeDate ?? (listing.isRolling ? "Rolling" : `Check the ${state.portalName} page`),
      open_date: null,
      close_date: listing.closeDate ?? null,
      is_rolling: Boolean(listing.isRolling),
      cost_sharing_required: false,
      cost_sharing_percentage: null,
      eligible_entity_types: Array.isArray(listing.eligibleEntityTypes)
        ? [...new Set(listing.eligibleEntityTypes.map(String))]
        : [],
      demographic_set_asides: [],
      geographic_restriction: "state",
      geographic_scope: {
        level: "state_specific",
        allowedStates: [code],
        admission: {
          eligibilityQuote: String(listing.eligibilityQuote ?? "").trim(),
          checkedAt: nowIso,
        },
      },
      application_method: "online_portal",
      direct_apply_url: listing.applyUrl,
      official_application_url: listing.applyUrl,
      portal_url: listing.applyUrl,
      source_solicitation_url: listing.applyUrl,
      is_free_to_apply: true,
      directory_only: false,
      summary_text:
        listing.summary ??
        `${state.name} opportunity listed on ${state.portalName}. Confirm eligibility and the current cycle on the official page.`,
      prerequisites: [
        `${state.name} eligibility rules apply`,
        `Confirm the current cycle on ${state.portalName}`,
      ],
      source_system: "state_portal_crawler",
      source_external_id: `${code}:${listing.externalId}`,
      last_synced_at: nowIso,
      updated_at: nowIso,
    },
    { isClosed, now },
  );
}

function readSnapshot() {
  try {
    const raw = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

async function runState(entry, now) {
  const module = await import(entry.module);
  const state = module.STATE;
  if (!state || typeof module.crawl !== "function") {
    throw new Error(`${entry.code} parser does not export STATE and crawl()`);
  }
  const outcome = await module.crawl();
  const listings = Array.isArray(outcome?.listings) ? outcome.listings : [];
  const rows = [];
  const held = [];
  const resolvedIds = new Set();
  const deleteIds = new Set();
  const rowsById = new Map();
  let seenListings = 0;
  let read = Number.isFinite(Number(outcome?.seen)) ? Number(outcome.seen) : 0;
  let rejected = 0;
  const warnings = Array.isArray(outcome?.warnings) ? [...outcome.warnings] : [];
  let droppedRepayable = 0;
  let droppedDuplicateIds = 0;
  for (const listing of listings) {
    if (!listing?.title || !listing?.applyUrl) continue;
    seenListings += 1;
    const row = toSiteGrant(listing, state, { now });
    if (isRepayableGrant({ id: row.id, title: row.title, summaryText: row.summary_text })) {
      droppedRepayable += 1;
      continue;
    }
    resolvedIds.add(row.id);
    // A closed business program records the closure. A closed page with no
    // quoted business eligibility is not a business grant at all; drop it.
    if (row.status === "closed") {
      const closedQuote = String(row.geographic_scope?.admission?.eligibilityQuote ?? "");
      if (!quoteSupportsBusiness(closedQuote)) {
        rejected += 1;
        deleteIds.add(row.id);
        continue;
      }
    }
    // A closed row records the closure; it never becomes an actionable card.
    if (row.status !== "closed") {
      const gate = gateGrantRow(row, { now });
      let admittedRow = gate.admitted ? row : null;
      // A business program with no printed window is a lead, not a loss.
      if (!gate.admitted && gate.verdict === "hold") {
        const lead = directoryLeadFromHold(row, gate, { now });
        if (lead && gateGrantRow(lead, { now }).admitted) admittedRow = lead;
      }
      if (!admittedRow) {
        if (gate.verdict === "hold") {
          held.push({
            id: row.id,
            title: row.title,
            funder: row.funder_name,
            url: row.portal_url,
            state: entry.code.toUpperCase(),
            source: "state_portal_crawler",
            reasons: gate.reasons,
          });
        } else {
          // Rejected rows leave the live table and are not kept as holds.
          rejected += 1;
          deleteIds.add(row.id);
        }
        continue;
      }
      if (admittedRow !== row) {
        rowsById.set(row.id, listing.title);
        rows.push(admittedRow);
        continue;
      }
    }
    // Postgres rejects an upsert whose batch repeats a key, so report the
    // collision and keep the first instead of losing the whole state's write.
    if (rowsById.has(row.id)) {
      warnings.push(
        `${listing.title} shares the id ${row.id} with ${rowsById.get(row.id)}; keeping the first.`,
      );
      droppedDuplicateIds += 1;
      continue;
    }
    rowsById.set(row.id, listing.title);
    rows.push(row);
  }
  // Listings the parser itself dropped (nonprofit-only, repayable, course)
  // must not linger in the hold file or the live table.
  const prefix = `${entry.code.toLowerCase()}-`;
  for (const dropped of Array.isArray(outcome?.droppedIds) ? outcome.droppedIds : []) {
    const id = String(dropped);
    const fullId = id.startsWith(prefix) ? id : `${prefix}${id}`;
    resolvedIds.add(fullId);
    deleteIds.add(fullId);
  }
  for (const entryHeld of held) deleteIds.add(entryHeld.id);
  if (read < seenListings) read = seenListings;
  return {
    code: entry.code,
    state,
    rows,
    held,
    read,
    resolvedIds: [...resolvedIds],
    deleteIds: [...deleteIds],
    rejected,
    seenListings,
    skipped: Number(outcome?.skipped ?? 0) + droppedRepayable + droppedDuplicateIds,
    warnings,
    error: null,
  };
}

async function main() {
  const now = new Date();
  const force = process.argv.includes("--force");
  const dryRun = process.argv.includes("--dry-run");
  const ledger = readLedger();
  const snapshot = readSnapshot();
  const previousStates =
    snapshot.states && typeof snapshot.states === "object" ? snapshot.states : {};
  const results = [];
  const skippedNotDue = [];
  let failed = 0;

  for (const entry of PARSERS) {
    const ledgerId = `state:${entry.code}`;
    if (!force && !isSourceDue(ledger.sources[ledgerId], now)) {
      skippedNotDue.push(entry.code);
      console.log(`${entry.code}: not due (next check later); skipped.`);
      continue;
    }
    try {
      const result = await runState(entry, now);
      const freshRows = result.rows.length;
      const previous = previousStates[result.code]?.grants ?? [];
      if (!dryRun) {
        recordSourceRun(ledger, {
          id: ledgerId,
          kind: "state",
          label: result.state?.name ?? entry.code,
          state: result.code,
          url: result.state?.listUrls?.[0] ?? result.state?.url ?? "",
          now,
          outcome: {
            status: "ok",
            rowsFound: freshRows + result.held.length,
            rowsAdmitted: freshRows,
            message: result.held.length
              ? `${result.held.length} held: ${result.held[0].reasons[0] ?? "gate"}`
              : result.warnings?.[0],
          },
        });
      }
      if (freshRows === 0 && (result.read ?? result.seenListings ?? 0) === 0) {
        // A page that served a bot challenge, or a portal between cycles, is not
        // a broken crawl: the previous rows stay and the run is green. A parser
        // that throws is still a failure, so real breakage is never silent.
        // A parser that read real listings and rejected them all is NOT a
        // blocked crawl: its empty result is the truth and is written as such.
        if (previous.length > 0) {
          console.warn(
            `::warning::${result.code} parser returned no listings this run; keeping ${previous.length} rows from the previous snapshot.`,
          );
          result.rows = previous;
        } else {
          console.warn(`::warning::${result.code} parser returned no listings this run.`);
        }
      }
      for (const warning of result.warnings) console.warn(`${result.code}: ${warning}`);
      console.log(
        `${result.code}: ${result.rows.length} rows, ${result.held.length} held, ${result.skipped} skipped${
          result.warnings.length ? `, ${result.warnings.length} warnings` : ""
        }.`,
      );
      results.push(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`::error::${entry.code} state crawl failed: ${message}`);
      const previous = previousStates[entry.code]?.grants ?? [];
      recordSourceRun(ledger, {
        id: ledgerId,
        kind: "state",
        label: entry.code,
        state: entry.code,
        now,
        outcome: { status: "error", rowsFound: 0, message },
      });
      results.push({
        code: entry.code,
        state: null,
        rows: previous,
        held: [],
        seenListings: 0,
        skipped: 0,
        warnings: [],
        error: message,
      });
      failed += 1;
    }
  }

  if (!dryRun) writeLedger(ledger);

  if (results.length === 0) {
    console.log(JSON.stringify({ ok: true, skippedNotDue }));
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, "db_sync_skipped=false\n");
    }
    return;
  }

  const removedIds = loadRemovedGrantIds();
  for (const result of results) {
    result.rows = filterRemovedGrants(result.rows, removedIds);
  }
  const upserts = results.flatMap((result) => result.rows);
  const heldEntries = results
    .filter((result) => !result.error)
    .flatMap((result) => result.held ?? [])
    .filter((entry) => !removedIds.has(entry.id));
  const resolvedIds = results
    .filter((result) => !result.error)
    .flatMap((result) => result.resolvedIds ?? []);
  const rejectedIds = results
    .filter((result) => !result.error)
    .flatMap((result) => result.deleteIds ?? [])
    .filter((id) => !upserts.some((row) => row.id === id));
  const rejectedCount = results.reduce((total, result) => total + (result.rejected ?? 0), 0);
  const fresh = results.reduce(
    (total, result) => total + (result.error ? 0 : result.rows.length) - 0,
    0,
  );

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: true,
          states: results.map((result) => ({
            code: result.code,
            seen: result.seenListings ?? 0,
            read: result.read ?? 0,
            admitted: result.rows.length,
                          held: result.held?.length ?? 0,
              rejected: result.rejected ?? 0,
              skipped: result.skipped,
            warnings: result.warnings,
            error: result.error,
            admittedSample: result.rows.slice(0, 8).map((row) => ({
              id: row.id,
              quote: row.geographic_scope?.admission?.eligibilityQuote ?? "",
            })),
          })),
          heldCount: heldEntries.length,
          held: heldEntries.slice(0, 25),
        },
        null,
        2,
      ),
    );
    return;
  }

  writeHeldState(heldEntries, {
    now,
    admittedIds: [...new Set([...upserts.map((row) => row.id), ...resolvedIds])],
  });

  if (upserts.length === 0 && heldEntries.length === 0) {
    console.error("::error::No state rows were crawled or restored; nothing was written.");
    process.exitCode = 1;
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    console.log(
      JSON.stringify({
        ok: true,
        dbSyncSkipped: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set",
        counts: Object.fromEntries(results.map((r) => [r.code, r.rows.length])),
        heldCount: heldEntries.length,
      }),
    );
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, "db_sync_skipped=true\n");
    }
    return;
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Rows that do not pass the strict gate leave the live table. They stay in
  // .github/grant-admission-hold.json with the reason, so nothing is lost.
  const blockedIds = [...new Set([...heldEntries.map((entry) => entry.id), ...rejectedIds])];
  for (let index = 0; index < blockedIds.length; index += 100) {
    const { error } = await supabase
      .from("site_grants")
      .delete()
      .in("id", blockedIds.slice(index, index + 100));
    if (error) {
      console.error(`::error::Held-row cleanup failed: ${error.message}`);
      failed += 1;
    }
  }

  for (const result of results) {
    if (result.rows.length === 0) continue;
    const { error } = await supabase.from("site_grants").upsert(result.rows, { onConflict: "id" });
    if (error) {
      console.error(`::error::${result.code} database write failed: ${error.message}`);
      failed += 1;
    }
  }
  try {
    await deleteRemovedSiteGrantsWithClient(supabase, removedIds);
  } catch (error) {
    console.error(
      `::error::Removed grant cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    failed += 1;
  }

  const snapshotStates = { ...previousStates };
  for (const result of results) {
    if (result.error || (result.read ?? result.seenListings ?? 0) === 0) continue;
    snapshotStates[result.code] = {
      state: result.state?.name ?? result.code,
      portal: result.state?.portalName ?? null,
      count: result.rows.length,
      grants: result.rows,
    };
  }
  const crawledResults = results.filter((r) => !r.error && (r.read ?? r.seenListings ?? 0) > 0);
  writeTrackedSnapshot(SNAPSHOT_PATH, {
    syncedAt: now.toISOString(),
    states: snapshotStates,
    counts: {
      ...(snapshot.counts && typeof snapshot.counts === "object" ? snapshot.counts : {}),
      ...Object.fromEntries(crawledResults.map((r) => [r.code, r.rows.length])),
    },
    errors: results.filter((r) => r.error).map((r) => `${r.code}: ${r.error}`),
  });

  console.log(
    JSON.stringify({
      ok: failed === 0,
      upsertedCount: upserts.length,
      freshCount: fresh,
      heldCount: heldEntries.length,
      rejectedCount,
      counts: Object.fromEntries(results.map((r) => [r.code, r.rows.length])),
      failedStates: results.filter((r) => r.error).map((r) => r.code),
    }),
  );

  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, "db_sync_skipped=false\n");
  }
  if (failed > 0) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
