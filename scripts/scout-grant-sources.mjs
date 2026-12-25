#!/usr/bin/env node
/**
 * Daily rotating state grant scout.
 *
 * Each day the scout picks a small batch of states, weighted by founder demand
 * and by how long a state has waited. For each state it runs one web search,
 * reads a few candidate pages, and admits a page only when the existing strict
 * rules pass AND the page's own geography names that state.
 *
 * Admitted pages become tracked ledger sources. On later runs the scout first
 * re-checks its own sources that are due under the ledger cadence. Rejected
 * pages are remembered for a cooldown so the scout does not re-read them.
 *
 * Flags: --dry-run (no DB or ledger writes), --state=OH (one state only),
 * --per-day=N (override the batch size).
 */
import fs from "node:fs";
import {
  admissionProblem,
  isArticleUrl,
  isNoiseSearchHost,
  parseSearchLinks,
  programPageToSiteGrant,
  statesInText,
  webSearchUrl,
} from "../supabase/functions/_shared/funder-discovery.mjs";
import {
  isSourceDue,
  noteRejectedCandidate,
  readLedger,
  recordSourceRun,
  wasRecentlyRejected,
  writeLedger,
} from "./grant-source-ledger.mjs";
import { SCOUT_STATES } from "./scout-states.mjs";
import { filterRemovedGrants } from "./removed-grants.mjs";
import {
  buildStateQuery,
  selectScoutStates,
  slugForId,
  tightenScoutGeography,
} from "./scout-helpers.mjs";

const SOURCE_SYSTEM = "state_scout";
const MAX_PAGES_PER_STATE = 4;
const MAX_ADMITTED_PER_STATE = 3;
const MAX_SCOUT_REVISITS = 8;
const SEARCH_RESULT_LIMIT = 8;
const MAX_PAGE_BYTES = 400_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const dryRun = process.argv.includes("--dry-run");
const onlyStateArg = ((process.argv.find((arg) => arg.startsWith("--state=")) ?? "").split("=")[1] ?? "")
  .trim()
  .toUpperCase();
const perDayArg = Number((process.argv.find((arg) => arg.startsWith("--per-day=")) ?? "").split("=")[1]);

function pagePlainText(html) {
  return String(html ?? "")
    .replace(/<script[\s\S]*?<\/script>/giu, " ")
    .replace(/<style[\s\S]*?<\/style>/giu, " ")
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/\s+/gu, " ")
    .trim();
}

function normalizeUrl(value) {
  return String(value ?? "")
    .replace(/[?#].*$/u, "")
    .replace(/\/+$/u, "");
}

async function fetchPage(url) {
  const response = await fetch(url, {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "user-agent":
        "Mozilla/5.0 (compatible; AutoGrantScout/1.0; +https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev)",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get("content-type") ?? "";
  if (type && !/text\/html|application\/xhtml/iu.test(type)) throw new Error(`not html (${type})`);
  return (await response.text()).slice(0, MAX_PAGE_BYTES);
}

async function fetchSearchLinks(query, braveKey) {
  if (braveKey) {
    const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(`${query} grant apply`)}&count=10`;
    let lastError;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: { accept: "application/json", "X-Subscription-Token": braveKey },
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        const results = Array.isArray(payload?.web?.results) ? payload.web.results : [];
        const seen = new Set();
        const links = [];
        for (const result of results) {
          const href = typeof result?.url === "string" ? normalizeUrl(result.url) : "";
          if (!/^https:\/\//u.test(href)) continue;
          let host;
          try {
            host = new URL(href).hostname.toLowerCase().replace(/^www\./u, "");
          } catch {
            continue;
          }
          if (isNoiseSearchHost(host) || isArticleUrl(href)) continue;
          const key = href.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          links.push({ url: href, host });
          if (links.length >= SEARCH_RESULT_LIMIT) break;
        }
        return links;
      } catch (error) {
        lastError = error;
        if (attempt < 2) await sleep(2000);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  const url = webSearchUrl({ keywords: [query], searchScope: "any", key: "scout" });
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          accept: "text/html",
          "user-agent":
            "Mozilla/5.0 (compatible; AutoGrantScout/1.0; +https://makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev)",
        },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 202 || response.status === 429 || response.status >= 500) {
        lastError = new Error(`search HTTP ${response.status}`);
      } else if (!response.ok) {
        throw new Error(`search HTTP ${response.status}`);
      } else {
        const html = (await response.text()).slice(0, 600_000);
        return parseSearchLinks(html, SEARCH_RESULT_LIMIT).map((link) => ({
          url: normalizeUrl(link.url),
          host: link.host,
        }));
      }
    } catch (error) {
      lastError = error;
    }
    if (attempt < 4) await sleep(3000 * attempt);
  }
  throw lastError instanceof Error ? lastError : new Error("search is rate-limiting this host");
}

function supabaseConfig() {
  const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/u, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) return null;
  return {
    url,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
  };
}

async function loadExistingPortalUrls(config) {
  const urls = new Set();
  for (let offset = 0; offset < 10_000; offset += 1000) {
    const response = await fetch(
      `${config.url}/rest/v1/site_grants?select=portal_url&limit=1000&offset=${offset}`,
      { headers: config.headers },
    );
    if (!response.ok) throw new Error(`site_grants read failed: HTTP ${response.status}`);
    const rows = await response.json();
    for (const row of Array.isArray(rows) ? rows : []) {
      const value = normalizeUrl(row?.portal_url);
      if (value) urls.add(value.toLowerCase());
    }
    if (!Array.isArray(rows) || rows.length < 1000) break;
  }
  return urls;
}

async function upsertGrants(config, rows) {
  const kept = filterRemovedGrants(rows);
  for (let index = 0; index < kept.length; index += 200) {
    const response = await fetch(`${config.url}/rest/v1/site_grants?on_conflict=id`, {
      method: "POST",
      headers: { ...config.headers, prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(kept.slice(index, index + 200)),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`site_grants upsert failed: ${response.status} ${detail.slice(0, 200)}`);
    }
  }
}

async function main() {
  const now = new Date();
  const nowIso = now.toISOString();
  const ledger = readLedger();
  const braveKey = process.env.BRAVE_SEARCH_API_KEY ?? "";
  const allStates = onlyStateArg ? SCOUT_STATES.filter((state) => state.code === onlyStateArg) : SCOUT_STATES;
  if (allStates.length === 0) {
    console.error(`::error::No state matches --state=${onlyStateArg}`);
    process.exitCode = 1;
    return;
  }
  const perDay = onlyStateArg
    ? 1
    : Math.max(1, Number.isFinite(perDayArg) && perDayArg > 0 ? perDayArg : braveKey ? 7 : 2);

  let config = null;
  if (!dryRun) {
    config = supabaseConfig();
    if (!config) {
      console.log(
        JSON.stringify({
          ok: true,
          dbSyncSkipped: "SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set",
        }),
      );
      return;
    }
  }

  let existingUrls = new Set();
  if (config) {
    try {
      existingUrls = await loadExistingPortalUrls(config);
    } catch (error) {
      console.error(`::warning::${error instanceof Error ? error.message : error}`);
    }
  }

  const rows = [];
  const revisited = [];
  const runRejected = new Set();

  // 1. Re-check the scout's own sources that are due under the ledger cadence.
  const dueScout = Object.values(ledger.sources)
    .filter((entry) => entry?.kind === "scout" && (!onlyStateArg || entry.state === onlyStateArg))
    .filter((entry) => isSourceDue(entry, now))
    .slice(0, MAX_SCOUT_REVISITS);
  for (const entry of dueScout) {
    try {
      const page = await fetchPage(entry.url);
      const situation = { key: entry.situationKey, search: entry.search, keywords: [entry.search] };
      const candidate = programPageToSiteGrant({
        page,
        url: entry.url,
        host: entry.host,
        situation,
        nowIso,
      });
      let outcomeStatus = "no-row";
      let reason = "page no longer passes the program check";
      if (candidate) {
        candidate.source_system = SOURCE_SYSTEM;
        const problem = admissionProblem(candidate);
        if (!problem) {
          const geo = tightenScoutGeography(candidate, entry.state, statesInText(pagePlainText(page)));
          if (geo.ok) {
            rows.push({ ...geo.row, source_system: SOURCE_SYSTEM });
            outcomeStatus = "row";
            reason = null;
            existingUrls.add(normalizeUrl(entry.url).toLowerCase());
          } else {
            reason = geo.reason;
          }
        } else {
          reason = problem;
        }
      }
      if (!dryRun) {
        recordSourceRun(ledger, {
          id: entry.id,
          kind: "scout",
          label: entry.label,
          state: entry.state,
          url: entry.url,
          host: entry.host,
          situationKey: entry.situationKey,
          search: entry.search,
          now,
          outcome: {
            status: "ok",
            rowsFound: candidate ? 1 : 0,
            rowsAdmitted: outcomeStatus === "row" ? 1 : 0,
            message: reason,
          },
        });
      }
      revisited.push({ id: entry.id, url: entry.url, outcome: outcomeStatus, reason });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!dryRun) {
        recordSourceRun(ledger, {
          id: entry.id,
          kind: "scout",
          label: entry.label,
          state: entry.state,
          url: entry.url,
          host: entry.host,
          situationKey: entry.situationKey,
          search: entry.search,
          now,
          outcome: { status: "error", rowsFound: 0, message },
        });
      }
      revisited.push({ id: entry.id, url: entry.url, outcome: "error", reason: message });
    }
    await sleep(250);
  }

  // 2. Search the states chosen for today.
  const stateRuns = [];
  {
    const picked = selectScoutStates({
      states: allStates,
      perDay,
      demandByState: ledger.demand?.byState ?? {},
      stateLedger: ledger.states ?? {},
      now,
    });
    for (const state of picked) {
      const query = buildStateQuery(state);
      const situation = {
        key: `scout-${state.code.toLowerCase()}`,
        search: query,
        keywords: [query],
      };
      const previous = ledger.states?.[state.code] ?? {};
      let links = [];
      let errorMessage = null;
      try {
        links = await fetchSearchLinks(query, braveKey);
      } catch (error) {
        errorMessage = error instanceof Error ? error.message : String(error);
        console.error(`::warning::Scout search for ${state.code} failed: ${errorMessage}`);
      }
      let checked = 0;
      let admitted = 0;
      let rejected = 0;
      const attempts = [];
      for (const link of links) {
        if (admitted >= MAX_ADMITTED_PER_STATE || checked >= MAX_PAGES_PER_STATE) break;
        const normalized = normalizeUrl(link.url).toLowerCase();
        if (
          existingUrls.has(normalized) ||
          wasRecentlyRejected(ledger, link.url, now) ||
          runRejected.has(normalized) ||
          Object.values(ledger.sources).some((item) => item?.kind === "scout" && item.url === link.url)
        ) {
          rejected += 1;
          continue;
        }
        checked += 1;
        try {
          const page = await fetchPage(link.url);
          const candidate = programPageToSiteGrant({
            page,
            url: link.url,
            host: link.host,
            situation,
            nowIso,
          });
          if (!candidate) {
            rejected += 1;
            runRejected.add(normalized);
            attempts.push({ url: link.url, outcome: "rejected", reason: "not a grant program page" });
            if (!dryRun) {
              noteRejectedCandidate(ledger, {
                url: link.url,
                host: link.host,
                state: state.code,
                reason: "not a grant program page",
                now,
              });
            }
            continue;
          }
          candidate.source_system = SOURCE_SYSTEM;
          const admission = admissionProblem(candidate);
          let row = candidate;
          let problem = admission;
          if (!problem) {
            const geo = tightenScoutGeography(candidate, state.code, statesInText(pagePlainText(page)));
            if (geo.ok) row = geo.row;
            else problem = geo.reason;
          }
          if (problem) {
            rejected += 1;
            runRejected.add(normalized);
            attempts.push({ url: link.url, title: candidate.title, outcome: "rejected", reason: problem });
            if (!dryRun) {
              noteRejectedCandidate(ledger, {
                url: link.url,
                host: link.host,
                state: state.code,
                reason: problem,
                now,
              });
            }
            continue;
          }
          rows.push({ ...row, source_system: SOURCE_SYSTEM });
          existingUrls.add(normalized);
          runRejected.add(normalized);
          admitted += 1;
          attempts.push({ url: link.url, title: row.title, outcome: "admitted", reason: null });
          if (!dryRun) {
            recordSourceRun(ledger, {
              id: `scout:${state.code}:${slugForId(`${link.host}${link.url}`, 70)}`,
              kind: "scout",
              label: row.title,
              state: state.code,
              url: link.url,
              host: link.host,
              situationKey: situation.key,
              search: query,
              now,
              outcome: { status: "ok", rowsFound: 1, rowsAdmitted: 1 },
            });
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          rejected += 1;
          runRejected.add(normalized);
          attempts.push({ url: link.url, outcome: "error", reason: message });
          if (!dryRun) {
            noteRejectedCandidate(ledger, {
              url: link.url,
              host: link.host,
              state: state.code,
              reason: `fetch failed: ${message}`,
              now,
            });
          }
        }
        await sleep(250);
      }

      if (!dryRun) {
        ledger.states ??= {};
        ledger.states[state.code] = {
          lastScoutAt: nowIso,
          searches: (Number(previous.searches) || 0) + 1,
          linksChecked: (Number(previous.linksChecked) || 0) + checked,
          admitted: (Number(previous.admitted) || 0) + admitted,
          rejected: (Number(previous.rejected) || 0) + rejected,
          lastError: errorMessage,
        };
        ledger.updatedAt = nowIso;
      }
      stateRuns.push({
        state: state.code,
        query,
        links: links.length,
        checked,
        admitted,
        rejected,
        error: errorMessage,
        attempts,
      });
      await sleep(braveKey ? 1100 : 3200);
    }
  }

  const summary = {
    ok: true,
    dryRun,
    searchEngine: braveKey ? "brave" : "keyless",
    perDay,
    revisited,
    states: stateRuns,
    rowCount: rows.length,
  };

  if (dryRun) {
    console.log(JSON.stringify({ ...summary, rows: rows.slice(0, 8) }, null, 2));
    return;
  }

  if (rows.length > 0) await upsertGrants(config, rows);
  writeLedger(ledger);
  console.log(JSON.stringify({ ...summary, rows: undefined }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`::error::State scout failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
