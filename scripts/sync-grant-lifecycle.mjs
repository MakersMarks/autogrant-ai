#!/usr/bin/env node
/**
 * Daily grant lifecycle sync.
 *
 * Keeps the checked directory, the live database table and the due watchlist
 * current without a person:
 *
 * 1. Marks an open checked row closed when its stated close date has passed.
 * 2. Reads the funder's own page for each open or closed checked row. A page
 *    that says applications are closed closes the row. A page that answers
 *    404/410 on two checks in a row closes the row. A closed row reopens when
 *    the page is readable again with a valid stored window, states a new future
 *    close date, or states rolling intake.
 * 3. Marks expired `site_grants` rows closed in the database (never deletes).
 * 4. Rechecks due watchlist pages and admits one to the live directory only
 *    when its own page states an award, a future deadline, business
 *    eligibility and an application route.
 *
 * The public snapshot is rebuilt after this step by the workflow, so a closed
 * row leaves the public pages in the same run. One unreachable page is a review
 * item, never a closure. Flags: --dry-run, --today=YYYY-MM-DD, --skip-pages,
 * --skip-watchlist.
 */
import fs from "node:fs";
import path from "node:path";
import { fetchWithRetry, htmlToLines, sleep } from "./state-portal-crawlers.mjs";
import { judgeRow } from "./check-grant-sources.mjs";
import { LIVE_ROW_SOURCES, livePageDecision, selectLiveWatchRows } from "./grant-lifecycle.mjs";
import { isRolling } from "./state-parsers/sc.mjs";
import { deleteRemovedSiteGrants, loadRemovedGrantIds } from "./removed-grants.mjs";
import {
  WATCHLIST_ERROR_RECHECK_DAYS,
  WATCHLIST_RECHECK_DAYS,
  addDays,
  applyPageChecks,
  closeExpiredPrograms,
  closeExpiredSiteGrants,
  ensureClosedDates,
  futureDeadlineFromHtml,
  grantResearchList,
  removeLongClosedPrograms,
  statusNeedsWrite,
  upsertSiteGrant,
  validDay,
  watchlistPromotion,
} from "./grant-lifecycle.mjs";

const DIRECTORY_PATH = path.resolve(process.cwd(), "src/data/grant-directory.json");
const WATCHLIST_PATH = path.resolve(process.cwd(), "src/data/grant-watchlist.json");
const REMOVED_PATH = path.resolve(process.cwd(), "src/data/removed-grants.json");
const STATUS_PATH = path.resolve(process.cwd(), ".github/grant-lifecycle-status.json");
const PAGE_CONCURRENCY = 4;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const skipPages = args.includes("--skip-pages");
const skipWatchlist = args.includes("--skip-watchlist");
const skipLiveWatch = args.includes("--skip-live-watch");
const liveLimitArg = Number((args.find((arg) => arg.startsWith("--live-limit=")) ?? "").split("=")[1]);
const liveLimit = Number.isFinite(liveLimitArg) && liveLimitArg > 0 ? Math.floor(liveLimitArg) : undefined;
const todayArg = (args.find((arg) => arg.startsWith("--today=")) ?? "").split("=")[1] ?? "";
if (todayArg && !validDay(todayArg)) {
  console.error("::error::--today must be YYYY-MM-DD");
  process.exit(1);
}
const now = new Date();
const nowIso = now.toISOString();
const today = todayArg || nowIso.slice(0, 10);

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

function readJson(filePath, fallback) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function needsPageCheck(program) {
  if (!program?.sourceUrl || !/^https:\/\//u.test(program.sourceUrl)) return false;
  if (program.reviewReason) return false;
  if (program.openRecursAnnually === true) return false;
  return program.status === "open" || program.status === "closed";
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    return "missing";
  }
}

async function checkPage(row) {
  try {
    const response = await fetchWithRetry(row.sourceUrl, { attempts: 2, timeout: 25_000 });
    const body = response.ok ? await response.text() : "";
    const verdict = judgeRow(
      { title: row.title, awardCeiling: row.awardCeiling },
      body,
      response.status,
    );
    const finalUrl = response.url || row.sourceUrl;
    const sameHost = hostOf(finalUrl) === hostOf(row.sourceUrl);
    const check = {
      verdict: verdict.verdict,
      httpStatus: response.status,
      closedWords: verdict.closedWords ?? [],
      sameHost,
      // A clean read that redirected inside the same site gives the corrected link.
      ...(sameHost &&
      verdict.verdict === "ok" &&
      finalUrl !== row.sourceUrl &&
      /^https:\/\//u.test(finalUrl)
        ? { redirectedTo: finalUrl }
        : {}),
    };
    if (row.status === "closed" && verdict.verdict === "ok") {
      check.newCloseDate = futureDeadlineFromHtml(body, nowIso);
      check.rolling = isRolling(htmlToLines(body));
    }
    return check;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`::warning::Page check failed for ${row.id}: ${message}`);
    return { verdict: "unreachable", httpStatus: 0, closedWords: [], error: message };
  }
}

async function runPageChecks(rows) {
  const groups = new Map();
  for (const row of rows) {
    const host = hostOf(row.sourceUrl);
    if (!groups.has(host)) groups.set(host, []);
    groups.get(host).push(row);
  }
  const queue = [...groups.values()];
  const checks = {};
  async function worker() {
    while (queue.length > 0) {
      const group = queue.shift();
      for (const row of group) {
        checks[row.id] = await checkPage(row);
        if (group.length > 1) await sleep(300);
      }
    }
  }
  await Promise.all(Array.from({ length: PAGE_CONCURRENCY }, () => worker()));
  return checks;
}

/** Open page-owned rows that the live watch may read today. */
async function listLiveWatchRows({ supabaseUrl, serviceRoleKey }) {
  const base = String(supabaseUrl ?? "").replace(/\/+$/u, "");
  const headers = {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
    accept: "application/json",
  };
  const rows = [];
  const sources = LIVE_ROW_SOURCES.join(",");
  for (let offset = 0; offset < 20_000; offset += 1000) {
    const url =
      `${base}/rest/v1/site_grants?select=id,title,portal_url,status,source_system,close_date,is_rolling,updated_at,award_ceiling` +
      `&status=eq.open&source_system=in.(${sources})&order=id.asc&limit=1000&offset=${offset}`;
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Live row read failed: HTTP ${response.status}`);
    const page = await response.json();
    const list = Array.isArray(page) ? page : [];
    rows.push(...list);
    if (list.length < 1000) break;
  }
  return rows;
}

/**
 * Read the funder's own page for open database rows and put away the ones that
 * now say applications are closed or answer 404/410 twice in a row.
 */
async function runLiveRowWatch({
  supabaseUrl,
  serviceRoleKey,
  previousPages = {},
  today,
  nowIso,
  dryRun,
  limit,
}) {
  const rows = await listLiveWatchRows({ supabaseUrl, serviceRoleKey });
  const selected = selectLiveWatchRows(rows, { previousPages, today, ...(limit ? { limit } : {}) });
  if (selected.length === 0) {
    return { checked: 0, closed: [], review: [], pages: { ...previousPages } };
  }
  const groups = new Map();
  for (const row of selected) {
    const host = hostOf(row.portal_url);
    if (!groups.has(host)) groups.set(host, []);
    groups.get(host).push(row);
  }
  const queue = [...groups.values()];
  const checks = {};
  async function worker() {
    while (queue.length > 0) {
      const group = queue.shift();
      for (const row of group) {
        try {
          const response = await fetchWithRetry(row.portal_url, { attempts: 1, timeout: 15_000 });
          const body = response.ok ? await response.text() : "";
          const verdict = judgeRow(
            { title: row.title, awardCeiling: row.award_ceiling ?? 0 },
            body,
            response.status,
          );
          const finalUrl = response.url || row.portal_url;
          checks[row.id] = {
            verdict: verdict.verdict,
            httpStatus: response.status,
            closedWords: verdict.closedWords ?? [],
            sameHost: hostOf(finalUrl) === hostOf(row.portal_url),
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          checks[row.id] = {
            verdict: "unreachable",
            httpStatus: 0,
            closedWords: [],
            sameHost: true,
            error: message,
          };
        }
        if (group.length > 1) await sleep(300);
      }
    }
  }
  await Promise.all(Array.from({ length: PAGE_CONCURRENCY }, () => worker()));

  const pages = { ...previousPages };
  const closed = [];
  const review = [];
  for (const row of selected) {
    const check = checks[row.id];
    const decision = livePageDecision(previousPages?.[row.id], check, { today });
    pages[row.id] = decision.page;
    if (decision.close) {
      closed.push({ id: row.id, title: row.title, reason: decision.reason });
    } else if (decision.reason) {
      review.push({ id: row.id, reason: decision.reason });
    } else if (check.verdict === "blocked") {
      review.push({
        id: row.id,
        reason: `funder page blocked the automated read (HTTP ${check.httpStatus}); confirm in a browser`,
      });
    } else if (check.verdict === "unreachable") {
      review.push({
        id: row.id,
        reason: `funder page could not be read${check.error ? `: ${check.error}` : ""}`,
      });
    }
  }
  // Keep the status file lean: drop ids that are no longer open page-owned rows.
  const currentIds = new Set(rows.map((row) => row.id));
  for (const id of Object.keys(pages)) {
    if (!currentIds.has(id)) delete pages[id];
  }
  const closedIds = closed.map((row) => row.id);
  if (!dryRun && closedIds.length > 0) {
    const base = String(supabaseUrl ?? "").replace(/\/+$/u, "");
    for (let index = 0; index < closedIds.length; index += 60) {
      const chunk = closedIds.slice(index, index + 60);
      const response = await fetch(`${base}/rest/v1/site_grants?id=in.(${chunk.join(",")})`, {
        method: "PATCH",
        headers: {
          apikey: serviceRoleKey,
          authorization: `Bearer ${serviceRoleKey}`,
          "content-type": "application/json",
          prefer: "return=minimal",
        },
        body: JSON.stringify({ status: "closed", updated_at: nowIso }),
      });
      if (!response.ok) throw new Error(`Live row close failed: HTTP ${response.status}`);
    }
  }
  return { checked: selected.length, closed: closedIds, review, pages };
}

async function runWatchlist({ supabaseUrl, serviceRoleKey, canWriteDatabase }) {
  const file = readJson(WATCHLIST_PATH, { programs: [] });
  const programs = Array.isArray(file.programs) ? file.programs : [];
  const due = programs.filter(
    (entry) => entry.recheckOn && entry.recheckOn <= today && !entry.promotedOn && entry.sourceUrl,
  );
  const results = [];
  const admitted = [];
  let changed = false;
  for (const entry of due) {
    let html = null;
    let readError = null;
    try {
      const response = await fetchWithRetry(entry.sourceUrl, { attempts: 2, timeout: 25_000 });
      if (response.ok) html = await response.text();
      else readError = `HTTP ${response.status}`;
    } catch (error) {
      readError = error instanceof Error ? error.message : String(error);
    }
    if (!html) {
      const result = `page could not be read: ${readError ?? "no response"}`;
      results.push({ id: entry.id, outcome: "error", reason: result });
      if (!dryRun) {
        entry.recheckOn = addDays(today, WATCHLIST_ERROR_RECHECK_DAYS);
        entry.lastRecheck = { on: today, result };
        changed = true;
      }
      continue;
    }
    const check = watchlistPromotion({ entry, html, url: entry.sourceUrl, nowIso });
    if (check.ok) {
      if (dryRun || !canWriteDatabase) {
        results.push({
          id: entry.id,
          outcome: "would-admit",
          rowId: check.row.id,
          title: check.row.title,
          ...(canWriteDatabase ? {} : { reason: "database not configured; left on the watchlist" }),
        });
        continue;
      }
      await upsertSiteGrant({ supabaseUrl, serviceRoleKey, rows: [check.row] });
      admitted.push({ id: entry.id, rowId: check.row.id, title: check.row.title });
      results.push({
        id: entry.id,
        outcome: "admitted",
        rowId: check.row.id,
        title: check.row.title,
      });
      entry.checkedOn = today;
      entry.reason = `Page rechecked ${today}: open, with an award and a future deadline; admitted to the live directory.`;
      entry.promotedOn = today;
      entry.promotedGrantId = check.row.id;
      delete entry.recheckOn;
      changed = true;
      continue;
    }
    results.push({ id: entry.id, outcome: "still-waiting", reason: check.reason });
    if (!dryRun) {
      entry.checkedOn = today;
      entry.reason = `Page rechecked ${today}: ${check.reason}.`;
      entry.recheckOn = addDays(today, WATCHLIST_RECHECK_DAYS);
      entry.lastRecheck = { on: today, result: check.reason };
      changed = true;
    }
  }
  if (changed && !dryRun) {
    file.updatedAt = today;
    writeJson(WATCHLIST_PATH, file);
  }
  return { checked: due.length, admitted, results, changed };
}

async function main() {
  loadLocalEnv();
  const supabaseUrl = (process.env.SUPABASE_URL ?? "").trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  const canWriteDatabase = Boolean(supabaseUrl && serviceRoleKey);
  const previousStatus = readJson(STATUS_PATH, {});
  const directory = readJson(DIRECTORY_PATH, null);
  if (!directory || !Array.isArray(directory.programs)) {
    throw new Error("Could not read src/data/grant-directory.json");
  }

  // 1. Close rows whose stated close date has passed.
  const byDate = closeExpiredPrograms(directory.programs, today);

  // 2. Read funder pages for open and closed checked rows.
  let checks = {};
  let pageChecksRan = false;
  if (!skipPages) {
    const rowsToCheck = byDate.programs.filter(needsPageCheck);
    checks = await runPageChecks(rowsToCheck);
    pageChecksRan = true;
  }
  const applied = applyPageChecks(byDate.programs, checks, {
    today,
    previousPages: previousStatus.pages ?? {},
  });
  const closedByPage = applied.closed;
  const reopened = applied.reopened;
  const redirects = applied.redirects;
  const reviewItems = applied.review;

  // Closed rows that predate the lifecycle get a removal-clock start date.
  // Rows closed for more than three years leave the directory and are listed
  // in removed-grants.json so the database copy cannot come back.
  const dated = ensureClosedDates(applied.programs, today);
  const removal = removeLongClosedPrograms(dated.programs, today);
  const finalPrograms = removal.programs;
  const closedForGood = grantResearchList(finalPrograms, today)
    .filter((item) => item.kind === "closed-for-good")
    .map((item) => item.id);

  const directoryChanged =
    byDate.closed.length > 0 ||
    closedByPage.length > 0 ||
    reopened.length > 0 ||
    redirects.length > 0 ||
    dated.changed ||
    removal.removed.length > 0;
  if (directoryChanged) {
    directory.updatedAt = today;
    directory.programs = finalPrograms;
    if (!dryRun) writeJson(DIRECTORY_PATH, directory);
  }

  if (!dryRun && removal.removed.length > 0) {
    const removedFile = readJson(REMOVED_PATH, { ids: [] });
    const ids = new Set(Array.isArray(removedFile.ids) ? removedFile.ids : []);
    for (const row of removal.removed) ids.add(row.id);
    removedFile.ids = [...ids];
    removedFile.updatedAt = today;
    writeJson(REMOVED_PATH, removedFile);
  }

  // 3. Mark expired database rows closed.
  let dbClosedIds = [];
  let dbSyncSkipped = false;
  if (!canWriteDatabase) {
    dbSyncSkipped = true;
  } else {
    const result = await closeExpiredSiteGrants({
      supabaseUrl,
      serviceRoleKey,
      today,
      nowIso,
      dryRun,
    });
    dbClosedIds = result.closedIds;
  }

  // 3a. Watch open page-owned database rows on the funder's own page. A row
  // whose page says applications are closed, or answers 404/410 twice, closes.
  let liveWatch = {
    checked: 0,
    closed: [],
    review: [],
    pages: previousStatus.livePages && typeof previousStatus.livePages === "object"
      ? previousStatus.livePages
      : {},
  };
  let liveWatchSkipped = false;
  if (skipLiveWatch || !canWriteDatabase) {
    liveWatchSkipped = true;
  } else {
    liveWatch = await runLiveRowWatch({
      supabaseUrl,
      serviceRoleKey,
      previousPages: previousStatus.livePages ?? {},
      today,
      nowIso,
      dryRun,
      limit: liveLimit,
    });
  }

  // 3b. Delete rows on the removed list from the live database. This includes
  // rows removed in this run, not only ids that were already on the file.
  const removedIds = new Set([
    ...loadRemovedGrantIds(REMOVED_PATH),
    ...removal.removed.map((row) => row.id),
  ]);
  let dbRemovedIds = [];
  let dbRemoveSkipped = false;
  if (!canWriteDatabase) {
    dbRemoveSkipped = true;
  } else {
    const result = await deleteRemovedSiteGrants({
      supabaseUrl,
      serviceRoleKey,
      removedIds,
      dryRun,
    });
    dbRemovedIds = result.deletedIds;
  }

  // 4. Recheck due watchlist programs and admit one only from its own page.
  const watchlist = skipWatchlist
    ? { checked: 0, admitted: [], results: [], changed: false }
    : await runWatchlist({ supabaseUrl, serviceRoleKey, canWriteDatabase });

  const allReviewItems = [...reviewItems, ...liveWatch.review];
  const summary = {
    syncedAt: nowIso,
    today,
    dryRun,
    closedByDate: byDate.closed,
    closedByPage,
    reopened,
    redirects,
    removed: removal.removed,
    reviewItems: allReviewItems,
    dbClosed: dbClosedIds,
    dbRemoved: dbRemovedIds,
    dbSyncSkipped,
    dbRemoveSkipped,
    liveWatch: {
      checked: liveWatch.checked,
      skipped: liveWatchSkipped,
      closed: liveWatch.closed,
      review: liveWatch.review,
    },
    watchlist,
  };

  const status = {
    syncedAt: nowIso,
    today,
    closedByDate: byDate.closed.map((row) => row.id),
    closedByPage: closedByPage.map((row) => row.id),
    reopened: reopened.map((row) => row.id),
    removed: removal.removed.map((row) => row.id),
    closedForGood,
    reviewItems: allReviewItems,
    dbClosed: dbClosedIds,
    dbRemoved: dbRemovedIds,
    dbSyncSkipped,
    dbRemoveSkipped,
    liveWatchSkipped,
    liveWatch: {
      checked: liveWatch.checked,
      closed: liveWatch.closed,
      review: liveWatch.review,
    },
    livePages: liveWatch.pages,
    watchlist: {
      checked: watchlist.checked,
      admitted: watchlist.admitted,
      results: watchlist.results,
    },
    pages: pageChecksRan ? applied.pages : (previousStatus.pages ?? {}),
  };
  // A redirect fix changes the directory, so the status file is written too and
  // keeps the current page checks and review items in step with the directory.
  const statusChanged =
    statusNeedsWrite(previousStatus, status, finalPrograms) || directoryChanged;
  if (!dryRun && statusChanged) writeJson(STATUS_PATH, status);

  console.log(JSON.stringify({ ok: true, ...summary }, null, 2));
}

main().catch((error) => {
  console.error(
    `::error::Grant lifecycle sync failed: ${error instanceof Error ? error.message : error}`,
  );
  process.exit(1);
});
