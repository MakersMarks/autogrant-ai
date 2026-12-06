#!/usr/bin/env node
/**
 * Nightly funder discovery from the USAspending public award record.
 *
 * The directory no longer grows by hand: each situation the quiz asks about is
 * looked up once, and whatever funders the public record shows are regenerated
 * as directory rows. A new funder needs no code change — it appears the next
 * time the upstream record contains it.
 *
 * Rows are directory-only with no deadline and no award amount, because a closed
 * award is not an open application. The workflow owns the schedule; this script
 * owns the shape (`funder-discovery.mjs` is the only place the shape lives).
 *
 * Flags: --dry-run prints the rows and writes nothing; --situation=<key> limits
 * the run to one situation for debugging.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import {
  SITUATIONS,
  SOURCE_SYSTEM,
  buildDiscoveredRows,
  usaspendingRequest,
} from "../supabase/functions/_shared/funder-discovery.mjs";

const dryRun = process.argv.includes("--dry-run");
const onlySituation = (process.argv.find((arg) => arg.startsWith("--situation=")) ?? "").split(
  "=",
)[1];
const nowIso = new Date().toISOString();

function recordDatabaseSyncSkipped(skipped) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) fs.appendFileSync(outputPath, `db_sync_skipped=${skipped}\n`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchAwards(situation) {
  const { url, body } = usaspendingRequest(situation);
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error(`USAspending ${response.status}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(2000 * attempt);
    }
  }
  throw new Error(`USAspending lookup failed for ${situation.key}: ${lastError?.message}`);
}

const situations = onlySituation
  ? SITUATIONS.filter((situation) => situation.key === onlySituation)
  : SITUATIONS;

if (situations.length === 0) {
  console.error(`Unknown situation "${onlySituation}". Known keys: ${SITUATIONS.map((s) => s.key).join(", ")}`);
  process.exit(1);
}

/**
 * A situation carries more than one phrase because the award record describes
 * work in more than one way. The first phrase that returns funders wins, and the
 * row quotes the phrase it actually used, so the card never claims a match the
 * upstream record did not make.
 */
async function discoverForSituation(situation) {
  for (const keyword of situation.keywords) {
    const scoped = { ...situation, keywords: [keyword] };
    const payload = await fetchAwards(scoped);
    const discovered = buildDiscoveredRows({ situation: scoped, payload, nowIso });
    if (discovered.length > 0) return { discovered, keyword };
  }
  return { discovered: [], keyword: situation.keywords[0] };
}

const rows = [];
const perSituation = [];
for (const situation of situations) {
  const { discovered, keyword } = await discoverForSituation(situation);
  rows.push(...discovered);
  perSituation.push({ situation: situation.key, keyword, funders: discovered.length });
}

// A run that finds nothing for every situation is a broken crawl or a changed
// upstream shape, never a quiet success: the workflow has to go red.
if (rows.length === 0) {
  console.error(
    JSON.stringify({ ok: false, reason: "no funder rows discovered", perSituation }, null, 2),
  );
  process.exit(1);
}

if (dryRun) {
  console.log(
    JSON.stringify(
      { ok: true, dryRun: true, count: rows.length, perSituation, rows: rows.slice(0, 6) },
      null,
      2,
    ),
  );
  process.exit(0);
}

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  recordDatabaseSyncSkipped(true);
  console.log(
    JSON.stringify({
      ok: true,
      upsertedCount: 0,
      dbSyncSkipped: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set",
      count: rows.length,
      perSituation,
    }),
  );
  process.exit(0);
}

// Required lazily, and through createRequire, so --dry-run needs no database
// package and the workflow can supply it through NODE_PATH like the other syncs.
const require = createRequire(import.meta.url);
const { createClient } = require("@supabase/supabase-js");
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { error: upsertError } = await supabase
  .from("site_grants")
  .upsert(rows, { onConflict: "id" });
if (upsertError) throw new Error(`Supabase upsert failed: ${upsertError.message}`);

// A funder that drops out of the award window must drop out of the directory;
// leaving the old row behind would keep a stale lead on screen forever.
const desired = new Set(rows.map((row) => row.id));
const { data: existing, error: readError } = await supabase
  .from("site_grants")
  .select("id")
  .eq("source_system", SOURCE_SYSTEM);
if (readError) throw new Error(`Supabase read failed: ${readError.message}`);

const stale = (existing ?? []).map((row) => row.id).filter((id) => !desired.has(id));
for (let index = 0; index < stale.length; index += 100) {
  const chunk = stale.slice(index, index + 100);
  const { error: deleteError } = await supabase.from("site_grants").delete().in("id", chunk);
  if (deleteError) throw new Error(`Supabase cleanup failed: ${deleteError.message}`);
}

recordDatabaseSyncSkipped(false);
console.log(
  JSON.stringify({
    ok: true,
    upsertedCount: rows.length,
    removedStale: stale.length,
    perSituation,
  }),
);
