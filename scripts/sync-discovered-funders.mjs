#!/usr/bin/env node
/**
 * Nightly funder and program discovery.
 *
 * The directory is not hand-maintained. For every situation the quiz asks about,
 * this script rebuilds its rows from three free public sources:
 *
 *   awards      — USAspending: which federal agencies paid for this work.
 *   foundations — ProPublica's IRS index: private grantmaking foundations.
 *   web         — the funders' own live pages, reached through a keyless search
 *                 and fetched before anything is stored.
 *
 * Every candidate passes admissionProblem() before it can be written: non-dilutive,
 * https source, named funder, no stated deadline or amount, demographic rows gated.
 *
 * The web pass rotates a batch of situations each night: the search engine
 * rate-limits hard, and a weekly refresh per situation is worth more than one run
 * that is blocked halfway through. Rows from situations not in tonight's batch are
 * left untouched rather than deleted.
 *
 * The local/foundation crawl reaches some of the same pages. Before writing, this
 * script reads the pages another crawler already owns and skips them, so the
 * same program is not added here only to be deleted by the dedupe at the end of
 * the run. The dedupe still runs as a backstop for rows written earlier.
 *
 * Flags: --dry-run prints what would be written; --situation=<key> limits the run;
 * --source=awards|foundations|web limits the sources; --all-web checks every web
 * situation in one run; --repair-scope re-derives geography on stored rows;
 * --dedupe-pages removes duplicate crawler rows.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import {
  SITUATIONS,
  SOURCE_SYSTEMS,
  admissionProblem,
  buildDiscoveredRows,
  foundationLeadToSiteGrant,
  foundationNameCandidate,
  isGrantmakingFoundation,
  parseFoundationLead,
  programPageToSiteGrant,
  programTextToSiteGrant,
  propublicaSearchUrl,
  usaspendingRequest,
} from "../supabase/functions/_shared/funder-discovery.mjs";
import { searchWeb } from "./search-client.mjs";
import { htmlToLines } from "./state-portal-crawlers.mjs";
import { eligibilityQuoteFromText, gateGrantRow } from "./grant-admission-gate.mjs";
import { isRolling } from "./state-parsers/sc.mjs";
import { repairDiscoveryScope } from "./discovery-scope-repair.mjs";
import {
  deleteRemovedSiteGrantsWithClient,
  filterRemovedGrants,
  loadRemovedGrantIds,
} from "./removed-grants.mjs";
import {
  dedupeFunderPages,
  discoveryRowsNotOwned,
  ownedFunderPages,
  readGrantRows,
  removeJunkPages,
} from "./funder-page-duplicates.mjs";

const PROPUBLICA_API = "https://projects.propublica.org/nonprofits/api/v2";
const MAX_FOUNDATION_LOOKUPS = 4;
const MAX_WEB_PAGES = 8;
const MAX_PAGE_BYTES = 200_000;
// A search key (Exa or Brave) does not rate-limit this way, so the batch rises.
// Brave's free tier is large, so it covers all 51 situations in two days; Exa
// reads page text with each search, so its batch is smaller and rotates through
// every situation in a week. The keyless engine blocks a host after a handful
// of queries, so without a key the batch stays small.
const WEB_BATCH = process.env.EXA_API_KEY ? 8 : process.env.BRAVE_SEARCH_API_KEY ? 26 : 4;

const dryRun = process.argv.includes("--dry-run");
// Re-derive geography on rows already written, without crawling. The nightly run
// does this after its upsert as well; this flag is how a one-off correction is
// made, and how the workflow can repair rows between web-batch rotations.
const repairOnly = process.argv.includes("--repair-scope");
// Drop discovery rows that duplicate a page another crawler already stored.
const dedupeOnly = process.argv.includes("--dedupe-pages");
// The weekly job covers every situation, not only tonight's rotating batch.
const allWeb = process.argv.includes("--all-web");
const onlySituation = (process.argv.find((arg) => arg.startsWith("--situation=")) ?? "").split(
  "=",
)[1];
const onlySource = (process.argv.find((arg) => arg.startsWith("--source=")) ?? "").split("=")[1];
const nowIso = new Date().toISOString();

function recordDatabaseSyncSkipped(skipped) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) fs.appendFileSync(outputPath, `db_sync_skipped=${skipped}\n`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (repairOnly || dedupeOnly) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      "::error::--repair-scope/--dedupe-pages need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
    process.exit(1);
  }
  const { createClient } = createRequire(import.meta.url)("@supabase/supabase-js");
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const result = {};
  if (repairOnly) result.scopeRepair = await repairDiscoveryScope(client, { dryRun });
  if (dedupeOnly) result.dedupe = await dedupeFunderPages(client, { dryRun });
  console.log(JSON.stringify({ ok: true, ...result }, null, 2));
  process.exit(0);
}

async function withRetry(label, task, attempts = 3) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(1500 * attempt);
    }
  }
  throw new Error(`${label}: ${lastError?.message ?? "failed"}`);
}

async function getJson(url, { emptyOn404 = false } = {}) {
  return withRetry(`GET ${url}`, async () => {
    const response = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "AutoGrantDiscovery/1.0" },
      signal: AbortSignal.timeout(20000),
    });
    // ProPublica answers a search that matches nothing with 404 and an empty
    // body, which is "no foundations", not a broken request.
    if (response.status === 404 && emptyOn404) return {};
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  });
}

async function postJson(url, body) {
  return withRetry(`POST ${url}`, async () => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "AutoGrantDiscovery/1.0" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  });
}

async function getHtml(url) {
  const response = await fetch(url, {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "user-agent":
        "Mozilla/5.0 (compatible; AutoGrantDiscovery/1.0; +https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev)",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get("content-type") ?? "";
  if (type && !/text\/html|application\/xhtml/iu.test(type)) throw new Error(`not html (${type})`);
  const text = await response.text();
  return text.slice(0, MAX_PAGE_BYTES);
}

// --- 1. Federal award history ------------------------------------------------

async function discoverAwards(situation) {
  const phrases = [...new Set([situation.awardKeyword, ...situation.keywords].filter(Boolean))];
  for (const keyword of phrases) {
    const scoped = { ...situation, awardKeyword: keyword };
    const { url, body } = usaspendingRequest(scoped);
    const payload = await postJson(url, body);
    const rows = buildDiscoveredRows({ situation: scoped, payload, nowIso, limit: 6 });
    if (rows.length > 0) return rows;
  }
  return [];
}

// --- 2. Private foundations --------------------------------------------------

async function discoverFoundations(situation) {
  const payload = await getJson(propublicaSearchUrl(situation), { emptyOn404: true });
  const candidates = (Array.isArray(payload?.organizations) ? payload.organizations : [])
    .filter(foundationNameCandidate)
    .slice(0, MAX_FOUNDATION_LOOKUPS);
  const rows = [];
  for (const candidate of candidates) {
    try {
      const record = await getJson(`${PROPUBLICA_API}/organizations/${candidate.ein}.json`);
      if (!isGrantmakingFoundation(record)) continue;
      const lead = parseFoundationLead(record);
      const row = lead ? foundationLeadToSiteGrant(lead, situation, nowIso) : null;
      if (row) rows.push(row);
    } catch {
      // One unreadable filing must not stop the others.
    }
    await sleep(250);
  }
  return rows;
}

// --- 3. Live program pages ---------------------------------------------------

/**
 * Brave, Exa or the keyless engine is picked by the shared search client, so
 * an out-of-credit key falls through to the next provider instead of returning
 * zero rows. Every page still has to pass the strict admission gate below.
 */
async function searchLinks(situation) {
  const { links } = await searchWeb({
    query: `${situation.search} grant apply`,
    limit: 10,
    contents: true,
  });
  return links;
}

async function discoverWeb(situation) {
  const links = await searchLinks(situation);
  const rows = [];
  const held = [];
  for (const link of links.slice(0, MAX_WEB_PAGES)) {
    try {
      let row = null;
      let pageLines = [];
      const readerText = typeof link.text === "string" ? link.text : "";
      // The search reader's page text is tried first: it works on pages that
      // block a plain fetch and avoids a slow fetch for every result.
      if (readerText) {
        const text = `${link.title ? `${link.title}\n` : ""}${readerText}`;
        row = programTextToSiteGrant({
          text,
          title: link.title ?? "",
          url: link.url,
          host: link.host,
          situation,
          nowIso,
        });
        if (row) pageLines = text.split(/\n+/u);
      }
      // Reader text can miss a link, a heading or a form that the HTML page
      // carries. Read the HTML page too when the reader text did not produce
      // a row, even when reader text was present.
      if (!row) {
        try {
          const page = await getHtml(link.url);
          row = programPageToSiteGrant({
            page,
            url: link.url,
            host: link.host,
            situation,
            nowIso,
          });
          if (row) pageLines = htmlToLines(page);
        } catch {
          row = null;
        }
      }
      if (!row && readerText) {
        held.push({
          id: `web-${situation.key}-${link.host}`,
          title: link.title ?? link.url,
          funder: link.host,
          url: link.url,
          state: null,
          source: SOURCE_SYSTEMS.web,
          reasons: ["page text did not pass the program check"],
        });
      }
      if (row) {
        const quote = eligibilityQuoteFromText(pageLines.join("\n")) ?? "";
        const scope =
          row.geographic_scope && typeof row.geographic_scope === "object"
            ? row.geographic_scope
            : {};
        row.geographic_scope = {
          ...scope,
          admission: { eligibilityQuote: quote, checkedAt: nowIso },
        };
        if (!row.close_date && !row.is_rolling && isRolling(pageLines)) {
          row.is_rolling = true;
          row.deadline = "Rolling";
        }
        // Only an explicit national statement gets the national place code; a
        // page with no stated geography is held, never widened to all states.
        if (scope.level === "national" && /national scope stated/iu.test(String(scope.basis ?? ""))) {
          row.eligible_states = ["ALL"];
          row.states = ["ALL"];
        }
        const gate = gateGrantRow(row, { now: new Date(nowIso) });
        if (!gate.admitted) {
          held.push({
            id: row.id,
            title: row.title,
            funder: row.funder_name,
            url: row.portal_url,
            state: null,
            source: SOURCE_SYSTEMS.web,
            reasons: gate.reasons,
          });
          row = null;
        }
      }
      if (row) rows.push(row);
    } catch {
      // A dead or unreadable result is simply not a listing.
    }
    await sleep(300);
  }
  return { rows, held };
}

/**
 * Situations the web pass refreshes every night. These are the municipal
 * facade/equipment microgrants and CDFI programs that early-stage main-street
 * founders actually win; on the rotation alone each one came up once every
 * twelve nights.
 */
const PRIORITY_WEB_SITUATIONS = [
  "main-street",
  "food-business",
  "personal-services",
  "agriculture",
  "childcare",
  "arts",
  "local-government",
  "company-grants",
];

/** Which situations tonight's web pass covers, so the search engine is not hammered. */
function webBatch(now = new Date()) {
  if (onlySituation) return new Set([onlySituation]);
  if (allWeb) return new Set(SITUATIONS.map((situation) => situation.key));
  const priority = PRIORITY_WEB_SITUATIONS.filter((key) =>
    SITUATIONS.some((situation) => situation.key === key),
  );
  if (SITUATIONS.length <= WEB_BATCH) return new Set(SITUATIONS.map((s) => s.key));
  const dayOfYear = Math.floor(
    (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
      Date.UTC(now.getUTCFullYear(), 0, 0)) /
      86_400_000,
  );
  const start = (dayOfYear * WEB_BATCH) % SITUATIONS.length;
  return new Set([
    ...priority,
    ...Array.from(
      { length: WEB_BATCH },
      (_, index) => SITUATIONS[(start + index) % SITUATIONS.length].key,
    ),
  ]);
}

// --- Run ---------------------------------------------------------------------

const situations = onlySituation
  ? SITUATIONS.filter((situation) => situation.key === onlySituation)
  : SITUATIONS;

if (situations.length === 0) {
  console.error(
    `Unknown situation "${onlySituation}". Known keys: ${SITUATIONS.map((s) => s.key).join(", ")}`,
  );
  process.exit(1);
}

const sources = [
  { name: "awards", system: SOURCE_SYSTEMS.awards, prefix: "discovered-", run: discoverAwards },
  {
    name: "foundations",
    system: SOURCE_SYSTEMS.foundations,
    prefix: "foundation-",
    run: discoverFoundations,
  },
  { name: "web", system: SOURCE_SYSTEMS.web, prefix: "web-", run: discoverWeb },
].filter((source) => !onlySource || source.name === onlySource);

if (sources.length === 0) {
  console.error(`Unknown source "${onlySource}". Use awards, foundations or web.`);
  process.exit(1);
}

const webKeys = webBatch();
const rows = [];
const heldRows = [];
const perSituation = [];
const failures = [];
const visited = Object.fromEntries(sources.map((source) => [source.name, []]));

for (const situation of situations) {
  const entry = { situation: situation.key, awards: 0, foundations: 0, web: 0, held: 0 };
  for (const source of sources) {
    if (source.name === "web" && !webKeys.has(situation.key)) continue;
    try {
      const discovered = await source.run(situation);
      const list = Array.isArray(discovered) ? discovered : (discovered?.rows ?? []);
      if (!Array.isArray(discovered) && Array.isArray(discovered?.held)) {
        heldRows.push(...discovered.held);
        entry.held = discovered.held.length;
      }
      const admitted = [];
      for (const row of list) {
        const problem = admissionProblem(row);
        if (problem) {
          failures.push({ id: row?.id, source: source.name, problem });
          continue;
        }
        admitted.push(row);
      }
      rows.push(...admitted);
      entry[source.name] = admitted.length;
      // Only a source that completed may drop stale rows for this situation.
      visited[source.name].push(situation.key);
    } catch (error) {
      failures.push({ situation: situation.key, source: source.name, problem: error.message });
    }
    if (source.name === "web") await sleep(1200);
  }
  perSituation.push(entry);
  if (!dryRun) console.error(`discovered ${situation.key}: ${JSON.stringify(entry)}`);
}

// Removed grants never come back from a crawl.
const removedIds = loadRemovedGrantIds();
const keptRows = filterRemovedGrants(rows, removedIds);
rows.length = 0;
rows.push(...keptRows);

// A run where every source failed, or found nothing at all, is a broken crawl or a
// changed upstream shape: it must not pass as a quiet empty night.
if (rows.length === 0) {
  console.error(
    JSON.stringify(
      { ok: false, reason: "no admissible rows", perSituation, failures: failures.slice(0, 20) },
      null,
      2,
    ),
  );
  process.exit(1);
}

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
let supabase = null;
if (supabaseUrl && serviceRoleKey) {
  const { createClient } = createRequire(import.meta.url)("@supabase/supabase-js");
  supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// The local/foundation crawl runs before this one and owns its pages. Writing a
// discovery copy of an owned page would only be deleted by the dedupe below, so
// skip it here. A failed read is a warning: the dedupe still cleans up after us.
let skippedOwned = 0;
let ownedPagesChecked = false;
if (supabase) {
  try {
    const owned = ownedFunderPages(await readGrantRows(supabase));
    const { kept, skipped } = discoveryRowsNotOwned(rows, owned);
    skippedOwned = skipped.length;
    ownedPagesChecked = true;
    rows.length = 0;
    rows.push(...kept);
  } catch (ownedError) {
    console.error(
      `::warning::Could not read pages owned by other crawlers; writing discovery rows unchanged: ${ownedError.message}`,
    );
  }
}

if (dryRun) {
  console.log(
    JSON.stringify(
      {
        ok: true,
        dryRun: true,
        count: rows.length,
        heldCount: heldRows.length,
        skippedOwned,
        ownedPagesChecked,
        perSituation,
        failures: failures.slice(0, 20),
        rows: rows.slice(0, 10),
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

if (!supabase) {
  recordDatabaseSyncSkipped(true);
  console.log(
    JSON.stringify({
      ok: true,
      upsertedCount: 0,
      dbSyncSkipped: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set",
      count: rows.length,
      heldCount: heldRows.length,
      perSituation,
    }),
  );
  process.exit(0);
}

if (rows.length > 0) {
  const { error: upsertError } = await supabase
    .from("site_grants")
    .upsert(rows, { onConflict: "id" });
  if (upsertError) throw new Error(`Supabase upsert failed: ${upsertError.message}`);
}

await deleteRemovedSiteGrantsWithClient(supabase, removedIds);

// A funder that drops out of the record must drop out of the directory. Cleanup is
// scoped to the situations this run actually covered, so a rotating web batch can
// never delete last night's rows for the situations it did not visit.
const desired = new Set(rows.map((row) => row.id));
let removedStale = 0;
for (const source of sources) {
  const prefixes = visited[source.name].map((key) => `${source.prefix}${key}-`);
  if (prefixes.length === 0) continue;
  const { data: existing, error: readError } = await supabase
    .from("site_grants")
    .select("id")
    .eq("source_system", source.system);
  if (readError) throw new Error(`Supabase read failed: ${readError.message}`);
  const stale = (existing ?? [])
    .map((row) => row.id)
    .filter((id) => !desired.has(id) && prefixes.some((prefix) => id.startsWith(prefix)));
  for (let index = 0; index < stale.length; index += 100) {
    const chunk = stale.slice(index, index + 100);
    const { error: deleteError } = await supabase.from("site_grants").delete().in("id", chunk);
    if (deleteError) throw new Error(`Supabase cleanup failed: ${deleteError.message}`);
    removedStale += chunk.length;
  }
}

// New rows are written with the page's own geography, but rows already stored
// from an earlier run keep whatever they were saved with. Repair them on every
// run so a rotating web batch cannot leave a city program claiming the country.
let scopeRepair = null;
try {
  scopeRepair = await repairDiscoveryScope(supabase);
} catch (repairError) {
  // A failed repair must not fail the crawl: the new rows are already correct.
  console.error(`::warning::Geography repair failed: ${repairError.message}`);
}

// The local/foundation crawl reads some of these same funder pages every night.
// Keep one row per page: the curated/crawler row wins, the discovery copy goes.
let dedupe = null;
try {
  dedupe = await dedupeFunderPages(supabase);
} catch (dedupeError) {
  // A failed dedupe must not fail the crawl: the rows are still correct, just
  // duplicated until the next run.
  console.error(`::warning::Funder-page dedupe failed: ${dedupeError.message}`);
}

// Old crawls stored privacy policies, sign-in screens, help pages and blog
// articles as grants. Remove them from the shared table, not only from the UI.
let junkCleanup = null;
try {
  junkCleanup = await removeJunkPages(supabase);
} catch (junkError) {
  console.error(`::warning::Junk-page cleanup failed: ${junkError.message}`);
}

recordDatabaseSyncSkipped(false);
console.log(
  JSON.stringify({
    ok: true,
    upsertedCount: rows.length,
    heldCount: heldRows.length,
    skippedOwned,
    removedStale,
    scopeRepair,
    dedupe,
    junkCleanup,
    perSituation,
    rejected: failures.length,
  }),
);
