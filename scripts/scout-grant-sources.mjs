#!/usr/bin/env node
/**
 * Daily rotating state grant scout.
 *
 * Each day the scout picks a small batch of states, weighted by founder demand
 * and by how long a state has waited. For each state it runs two web searches
 * through the shared search client (Exa, Brave, then the keyless engine), reads
 * a few candidate pages, and admits a page only when it passes the strict
 * admission gate: a quoted sentence that says a business may apply, a stated
 * place, and, for an actionable page, an open or rolling window.
 *
 * Admitted pages become tracked ledger sources. On later runs the scout first
 * re-checks its own sources that are due under the ledger cadence. A page that
 * no longer passes the gate leaves the live table and is recorded in the hold
 * file; a page that says applications are closed closes its row.
 *
 * Rejected pages are remembered for a cooldown so the scout does not re-read
 * them. When every search fails, the run exits non-zero: a blocked search must
 * never look like a quiet day.
 *
 * Flags: --dry-run (no DB or ledger writes), --state=OH (one state only),
 * --per-day=N (override the batch size).
 */
import fs from "node:fs";
import {
  programPageToSiteGrant,
  programTextToSiteGrant,
  verifyProgramPage,
  verifyProgramText,
} from "../supabase/functions/_shared/funder-discovery.mjs";
import {
  isSourceDue,
  noteRejectedCandidate,
  readLedger,
  recordSourceRun,
  wasRecentlyRejected,
  writeLedger,
} from "./grant-source-ledger.mjs";
import { htmlToLines } from "./state-portal-crawlers.mjs";
import { writeHeldState } from "./grant-admission-gate.mjs";
import { SCOUT_STATES } from "./scout-states.mjs";
import { filterRemovedGrants } from "./removed-grants.mjs";
import { fetchContentText, searchProviders, searchWeb } from "./search-client.mjs";
import {
  buildStateQueries,
  prepareScoutRow,
  scoutRowId,
  selectScoutStates,
  slugForId,
} from "./scout-helpers.mjs";

const SOURCE_SYSTEM = "state_scout";
const MAX_PAGES_PER_STATE = 12;
const MAX_PAGES_PER_QUERY = 3;
const MAX_ADMITTED_PER_STATE = 4;
const MAX_SCOUT_REVISITS = 8;
const SEARCH_RESULT_LIMIT = 8;
const MAX_PAGE_BYTES = 400_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const dryRun = process.argv.includes("--dry-run");
const onlyStateArg = ((process.argv.find((arg) => arg.startsWith("--state=")) ?? "").split("=")[1] ?? "")
  .trim()
  .toUpperCase();
const perDayArg = Number((process.argv.find((arg) => arg.startsWith("--per-day=")) ?? "").split("=")[1]);

function normalizeUrl(value) {
  return String(value ?? "")
    .replace(/[?#].*$/u, "")
    .replace(/\/+$/u, "");
}

async function fetchPage(url) {
  const response = await fetch(url, {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "accept-language": "en-US,en;q=0.9",
      "user-agent":
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get("content-type") ?? "";
  if (type && !/text\/html|application\/xhtml/iu.test(type)) throw new Error(`not html (${type})`);
  return (await response.text()).slice(0, MAX_PAGE_BYTES);
}

async function fetchSearchLinks(query) {
  // Ask Exa for page text so official pages behind a bot block or a JavaScript
  // shell can still be judged from their own words.
  return searchWeb({ query, limit: SEARCH_RESULT_LIMIT, contents: true });
}

/**
 * Build a candidate from the fetched HTML first, then from the search reader's
 * page text. Both paths run the same verification and return the page words
 * for the strict gate and the eligibility quote.
 */
function buildCandidate({ page, text, title, url, host, situation, nowIso }) {
  let htmlReason = null;
  let textReason = null;
  // The search reader's page text is tried first: many official pages answer a
  // plain fetch with a cookie shell that hides the amount and eligibility.
  if (text) {
    const pageText = `${title ? `${title}\n` : ""}${text}`;
    const candidate = programTextToSiteGrant({
      text: pageText,
      title,
      url,
      host,
      situation,
      nowIso,
    });
    if (candidate) return { candidate, pageText, source: "text" };
    textReason = verifyProgramText({ text: pageText, title, url, nowIso }).reason ?? null;
  }
  if (page) {
    const candidate = programPageToSiteGrant({ page, url, host, situation, nowIso });
    if (candidate) return { candidate, pageText: pageLines(page).join("\n"), source: "html" };
    htmlReason = verifyProgramPage(page, url, nowIso).reason ?? null;
  }
  return {
    candidate: null,
    pageText: text ? `${title ? `${title}\n` : ""}${text}` : page ? pageLines(page).join("\n") : "",
    source: text ? "text" : "html",
    reason:
      htmlReason && textReason
        ? `${htmlReason}; reader text: ${textReason}`
        : (textReason ?? htmlReason ?? "no page could be read"),
  };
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
  return kept.map((row) => row.id);
}

/** Remove rows whose page no longer passes the gate, or that the gate rejects. */
async function deleteGrants(config, ids) {
  for (let index = 0; index < ids.length; index += 100) {
    const chunk = ids.slice(index, index + 100);
    const response = await fetch(`${config.url}/rest/v1/site_grants?id=in.(${chunk.join(",")})`, {
      method: "DELETE",
      headers: { ...config.headers, prefer: "return=minimal" },
    });
    if (!response.ok) throw new Error(`site_grants delete failed: HTTP ${response.status}`);
  }
}

/** Mark a row closed when its funder's own page now says applications are closed. */
async function closeGrants(config, ids, nowIso) {
  for (let index = 0; index < ids.length; index += 60) {
    const chunk = ids.slice(index, index + 60);
    const response = await fetch(`${config.url}/rest/v1/site_grants?id=in.(${chunk.join(",")})`, {
      method: "PATCH",
      headers: { ...config.headers, prefer: "return=minimal" },
      body: JSON.stringify({ status: "closed", updated_at: nowIso }),
    });
    if (!response.ok) throw new Error(`site_grants close failed: HTTP ${response.status}`);
  }
}

function pageLines(html) {
  return htmlToLines(html);
}

function linkRank(link) {
  const official = /\.(?:gov|us)$/u.test(String(link?.host ?? "")) ? 0 : 2;
  let pathname = "";
  try {
    pathname = new URL(link.url).pathname;
  } catch {
    pathname = "";
  }
  const pdf = /\.pdf$/iu.test(pathname) ? 3 : 0;
  return official + pdf;
}

async function main() {
  const now = new Date();
  const nowIso = now.toISOString();
  const ledger = readLedger();
  const searchReady = searchProviders().some((name) => name !== "duckduckgo");
  const allStates = onlyStateArg ? SCOUT_STATES.filter((state) => state.code === onlyStateArg) : SCOUT_STATES;
  if (allStates.length === 0) {
    console.error(`::error::No state matches --state=${onlyStateArg}`);
    process.exitCode = 1;
    return;
  }
  // 51 scout jurisdictions (50 states plus DC) at 8 per day completes a full
  // weekly pass with a real search provider. Without one, stay gentle.
  const perDay = onlyStateArg
    ? 1
    : Math.max(1, Number.isFinite(perDayArg) && perDayArg > 0 ? perDayArg : searchReady ? 8 : 2);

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
  const held = [];
  const settledIds = new Set();
  const removeIds = new Set();
  const closeIds = new Set();
  const revisited = [];
  const runRejected = new Set();
  const providersUsed = new Set();

  // 1. Re-check the scout's own sources that are due under the ledger cadence.
  const dueScout = Object.values(ledger.sources)
    .filter((entry) => entry?.kind === "scout" && (!onlyStateArg || entry.state === onlyStateArg))
    .filter((entry) => isSourceDue(entry, now))
    .slice(0, MAX_SCOUT_REVISITS);
  for (const entry of dueScout) {
    const situationKey = entry.situationKey || `scout-${String(entry.state ?? "").toLowerCase()}`;
    const oldRowId = scoutRowId(situationKey, entry.host, entry.url);
    try {
      const situation = { key: situationKey, search: entry.search, keywords: [entry.search] };
      let page = null;
      let fetchError = null;
      try {
        page = await fetchPage(entry.url);
      } catch (error) {
        fetchError = error instanceof Error ? error.message : String(error);
      }
      const readerText = page ? "" : await fetchContentText({ url: entry.url });
      if (!page && !readerText) throw new Error(fetchError ?? "page could not be read");
      const built = buildCandidate({
        page,
        text: readerText,
        title: "",
        url: entry.url,
        host: entry.host,
        situation,
        nowIso,
      });
      const candidate = built.candidate;
      const pageText = built.pageText;
      let outcomeStatus = "no-row";
      let reason = null;
      let removed = false;
      if (candidate) {
        const prepared = prepareScoutRow({
          candidate,
          pageText,
          stateCode: entry.state,
          now,
          nowIso,
        });
        if (prepared.ok) {
          rows.push({ ...prepared.row, source_system: SOURCE_SYSTEM });
          outcomeStatus = "row";
          existingUrls.add(normalizeUrl(entry.url).toLowerCase());
          settledIds.add(prepared.row.id);
        } else {
          reason = prepared.reasons.join("; ");
          outcomeStatus = prepared.verdict === "hold" ? "held" : "rejected";
          // A page that no longer passes the gate leaves the live table.
          const rowId = prepared.row?.id ?? candidate.id ?? oldRowId;
          settledIds.add(rowId);
          removeIds.add(rowId);
          removed = true;
          if (prepared.verdict === "hold") {
            held.push({
              id: rowId,
              title: prepared.row?.title ?? candidate.title,
              funder: prepared.row?.funder_name ?? candidate.funder_name,
              url: entry.url,
              state: entry.state ?? null,
              source: SOURCE_SYSTEM,
              reasons: prepared.reasons,
            });
          }
        }
      } else {
        reason = built.reason ?? "the page no longer passes the program check";
        settledIds.add(oldRowId);
        if (/applications? (?:are |is )?(?:now )?closed|no longer accepting|deadline has passed/iu.test(reason ?? "")) {
          // The funder's own page proves the program closed; put it away.
          outcomeStatus = "closed";
          closeIds.add(oldRowId);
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
          situationKey,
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
      revisited.push({
        id: entry.id,
        url: entry.url,
        outcome: outcomeStatus,
        reason,
        ...(removed ? { removed: true } : {}),
      });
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
          situationKey,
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
      const queries = buildStateQueries(state);
      const situation = {
        key: `scout-${state.code.toLowerCase()}`,
        search: queries[0],
        keywords: [queries[0]],
      };
      const previous = ledger.states?.[state.code] ?? {};
      const errors = [];
      const seenLinks = new Set();
      let linksChecked = 0;
      let admitted = 0;
      let rejected = 0;
      let heldCount = 0;
      const attempts = [];
      for (const query of queries) {
        if (admitted >= MAX_ADMITTED_PER_STATE || linksChecked >= MAX_PAGES_PER_STATE) break;
        let queryChecked = 0;
        let links = [];
        try {
          const result = await fetchSearchLinks(query);
          links = result.links;
          providersUsed.add(result.provider);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          errors.push(`${query}: ${message}`);
          console.error(`::warning::Scout search for ${state.code} failed: ${message}`);
        }
        // Official .gov/.us HTML pages first, then other HTML, then PDFs, so
        // the small per-query read budget goes to pages that can be judged.
        const ranked = [...links].sort((left, right) => linkRank(left) - linkRank(right));
        for (const link of ranked) {
          if (
            admitted >= MAX_ADMITTED_PER_STATE ||
            linksChecked >= MAX_PAGES_PER_STATE ||
            queryChecked >= MAX_PAGES_PER_QUERY
          ) {
            break;
          }
          const normalized = normalizeUrl(link.url).toLowerCase();
          if (seenLinks.has(normalized)) continue;
          seenLinks.add(normalized);
          if (
            existingUrls.has(normalized) ||
            wasRecentlyRejected(ledger, link.url, now) ||
            runRejected.has(normalized) ||
            Object.values(ledger.sources).some((item) => item?.kind === "scout" && item.url === link.url)
          ) {
            rejected += 1;
            continue;
          }
          linksChecked += 1;
          queryChecked += 1;
          try {
            const linkSituation = { ...situation, keywords: [query], search: query };
            let page = null;
            let fetchError = null;
            try {
              page = await fetchPage(link.url);
            } catch (error) {
              fetchError = error instanceof Error ? error.message : String(error);
            }
            const readerText = typeof link.text === "string" ? link.text : "";
            if (!page && !readerText) throw new Error(fetchError ?? "page could not be read");
            const built = buildCandidate({
              page,
              text: readerText,
              title: link.title ?? "",
              url: link.url,
              host: link.host,
              situation: linkSituation,
              nowIso,
            });
            const candidate = built.candidate;
            const pageText = built.pageText;
            if (!candidate) {
              const reason = built.reason ?? "not a grant program page";
              rejected += 1;
              runRejected.add(normalized);
              attempts.push({ url: link.url, outcome: "rejected", reason });
              if (!dryRun) {
                noteRejectedCandidate(ledger, {
                  url: link.url,
                  host: link.host,
                  state: state.code,
                  reason,
                  now,
                });
              }
              continue;
            }
            const prepared = prepareScoutRow({
              candidate,
              pageText,
              stateCode: state.code,
              now,
              nowIso,
            });
            if (!prepared.ok) {
              rejected += 1;
              if (prepared.verdict === "hold") heldCount += 1;
              runRejected.add(normalized);
              attempts.push({
                url: link.url,
                title: candidate.title,
                outcome: prepared.verdict === "hold" ? "held" : "rejected",
                reason: prepared.reasons.join("; "),
              });
              if (prepared.verdict === "hold") {
                held.push({
                  id: prepared.row?.id ?? candidate.id,
                  title: prepared.row?.title ?? candidate.title,
                  funder: prepared.row?.funder_name ?? candidate.funder_name,
                  url: link.url,
                  state: state.code,
                  source: SOURCE_SYSTEM,
                  reasons: prepared.reasons,
                });
              }
              if (!dryRun) {
                noteRejectedCandidate(ledger, {
                  url: link.url,
                  host: link.host,
                  state: state.code,
                  reason: prepared.reasons.join("; "),
                  now,
                });
              }
              continue;
            }
            const row = { ...prepared.row, source_system: SOURCE_SYSTEM };
            rows.push(row);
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
        if (admitted < MAX_ADMITTED_PER_STATE && linksChecked < MAX_PAGES_PER_STATE) await sleep(400);
      }

      const errorMessage = errors.length > 0 ? errors.join(" | ").slice(0, 300) : null;
      if (!dryRun) {
        ledger.states ??= {};
        ledger.states[state.code] = {
          lastScoutAt: nowIso,
          searches: (Number(previous.searches) || 0) + queries.length,
          linksChecked: (Number(previous.linksChecked) || 0) + linksChecked,
          admitted: (Number(previous.admitted) || 0) + admitted,
          rejected: (Number(previous.rejected) || 0) + rejected,
          lastError: errorMessage,
        };
        ledger.updatedAt = nowIso;
      }
      stateRuns.push({
        state: state.code,
        queries,
        links: seenLinks.size,
        checked: linksChecked,
        admitted,
        held: heldCount,
        rejected,
        error: errorMessage,
        attempts,
      });
      await sleep(500);
    }
  }

  const fatalSearch = stateRuns.length > 0 && stateRuns.every((run) => run.error) && rows.length === 0;

  const summary = {
    ok: !fatalSearch,
    dryRun,
    searchEngine: providersUsed.size > 0 ? [...providersUsed].join(",") : "none",
    perDay,
    revisited,
    states: stateRuns,
    rowCount: rows.length,
    heldCount: held.length,
    removedCount: removeIds.size,
    closedCount: closeIds.size,
  };

  if (dryRun) {
    console.log(
      JSON.stringify(
        { ...summary, rows: rows.slice(0, 8), held: held.slice(0, 20) },
        null,
        2,
      ),
    );
    if (fatalSearch) {
      console.error("::error::State scout search failed for every selected state.");
      process.exitCode = 1;
    }
    return;
  }

  if (fatalSearch) {
    console.error(
      `::error::State scout search failed for every selected state: ${stateRuns
        .map((run) => `${run.state}: ${run.error}`)
        .join(" | ")
        .slice(0, 500)}`,
    );
  }

  const admittedIds = rows.length > 0 ? await upsertGrants(config, rows) : [];
  const admittedSet = new Set(admittedIds);
  const removable = [...removeIds].filter((id) => !admittedSet.has(id));
  if (removable.length > 0) await deleteGrants(config, removable);
  const closable = [...closeIds].filter((id) => !admittedSet.has(id) && !removable.includes(id));
  if (closable.length > 0) await closeGrants(config, closable, nowIso);
  writeHeldState(held, { now, admittedIds: [...new Set([...admittedIds, ...settledIds])] });
  writeLedger(ledger);
  console.log(JSON.stringify({ ...summary, rows: undefined, held: undefined }));
  if (fatalSearch) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`::error::State scout failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
