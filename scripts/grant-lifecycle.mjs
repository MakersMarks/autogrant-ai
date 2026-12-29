/**
 * Pure rules for keeping the grant directory current without a person.
 *
 * The daily lifecycle job reads these rules. They are kept separate from the
 * network and file code so the honesty rules stay easy to test:
 *
 * - A row closes when its stated close date has passed.
 * - A row closes when its funder's own page says applications are closed, or
 *   answers 404/410 on two checks in a row.
 * - A row whose page says the program is closed for good stays closed and
 *   leaves the directory after three years, recorded in removed-grants.json.
 * - Any other closed row reopens only from page evidence: the page is readable
 *   again while its stored window is still valid, the page states a new future
 *   close date, or the page states rolling intake.
 * - A watchlist program returns only when its own page states an award, a
 *   future deadline, business eligibility and an application route.
 * - No fact is invented; silence on a page is never proof of permanent closure.
 */
import { isDeepStrictEqual } from "node:util";
import {
  CLOSED_FOR_GOOD_REASON,
  CLOSED_REMOVE_YEARS,
  CLOSED_RESEARCH_YEARS,
} from "./grant-closure-signals.mjs";
import { filterRemovedGrants, loadRemovedGrantIds } from "./removed-grants.mjs";
import {
  admissionProblem,
  amountFromPage,
  deadlineFromPage,
  deriveGeographicScope,
  eligibilityFromPage,
  isNoiseSearchHost,
  programPageToSiteGrant,
  verifyProgramPage,
} from "../supabase/functions/_shared/funder-discovery.mjs";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const CLOSED_BY_DATE_REASON = "close date passed";
export const CLOSED_BY_PAGE_REASON = "funder page says applications are closed";
export const WATCHLIST_RECHECK_DAYS = 30;
export const WATCHLIST_ERROR_RECHECK_DAYS = 14;
export const WATCHLIST_PROMOTED_SOURCE = "watchlist_recheck";

const WATCHLIST_AGGREGATOR_HOSTS =
  /(^|\.)(?:grantcompass\.co|startupowl\.com|grantzen\.org|tailorbrands\.com|swoopfunding\.com)$/u;
const WATCHLIST_BUSINESS_ELIGIBLE =
  /\bfor[\s-]?profit\b|\bsmall business(?:es)?\b|\bbusiness(?:es)?\b/iu;
const WATCHLIST_NONPROFIT_ONLY =
  /\bonly\s+(?:to\s+|for\s+)?non-?profits?\b|\bnon-?profits?\s+only\b|\bnon-?profit\s+organizations?\s+only\b/iu;

/** A real calendar day written as YYYY-MM-DD. */
export function validDay(value) {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Add whole days to a calendar day, staying in UTC. */
export function addDays(day, days) {
  if (!validDay(day)) throw new Error("Expected a calendar date");
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The same calendar day, a number of whole years earlier. */
export function yearsBefore(day, years) {
  if (!validDay(day)) throw new Error("Expected a calendar date");
  const [year, month, date] = day.split("-").map(Number);
  const targetYear = year - years;
  const lastDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
  return `${String(targetYear).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(date, lastDay)).padStart(2, "0")}`;
}

/** "January 15, 2027" from "2027-01-15". */
export function formatLongDate(day) {
  if (!validDay(day)) throw new Error("Expected a calendar date");
  const [year, month, date] = day.split("-").map(Number);
  return `${MONTHS[month - 1]} ${date}, ${year}`;
}

/** True when the daily job closed a row from page evidence, not its date. */
export function isPageClosure(program) {
  return String(program?.closedReason ?? "").startsWith("funder page ");
}

/**
 * Close open rows whose stated close date has passed. The closing day itself
 * stays open. Recurring annual rows keep their row so the opening calendar can
 * show the next expected opening. No row is deleted.
 */
export function closeExpiredPrograms(programs, today) {
  if (!validDay(today)) throw new Error("Expected a calendar date");
  const closed = [];
  const next = programs.map((program) => {
    if (program.status !== "open") return program;
    if (program.openRecursAnnually === true) return program;
    const closeDay = String(program.closeDate ?? "").slice(0, 10);
    if (!validDay(closeDay) || closeDay >= today) return program;
    closed.push({ id: program.id, closeDate: closeDay });
    return {
      ...program,
      status: "closed",
      closedOn: today,
      closedReason: CLOSED_BY_DATE_REASON,
    };
  });
  return { programs: next, closed };
}

/** Tags, scripts and entities out of a page, leaving its readable words. */
export function pageText(html) {
  return String(html ?? "")
    .replace(/<script[\s\S]*?<\/script>/giu, " ")
    .replace(/<style[\s\S]*?<\/style>/giu, " ")
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&quot;/giu, '"')
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * A future close date the page itself labels (application deadline, due date,
 * closes). A bare date on the page is never a deadline.
 */
export function futureDeadlineFromHtml(html, nowIso = new Date().toISOString()) {
  return deadlineFromPage(pageText(html), nowIso);
}

function withoutClosure(program) {
  const { closedOn, closedReason, ...rest } = program;
  return rest;
}

/** True when both URLs are valid HTTPS addresses on the same host. */
function sameHostHttpsUrl(from, to) {
  try {
    const left = new URL(from);
    const right = new URL(to);
    if (left.protocol !== "https:" || right.protocol !== "https:") return false;
    const normal = (host) => host.toLowerCase().replace(/^www\./u, "");
    return normal(left.hostname) === normal(right.hostname);
  } catch {
    return false;
  }
}

/**
 * Apply the page checks to the checked directory. Pure: takes the per-row
 * check results and returns the next rows, the changes and the state that the
 * next run needs (two 404/410 answers in a row before a row closes).
 */
export function applyPageChecks(programs, checksById, { today, previousPages = {} } = {}) {
  if (!validDay(today)) throw new Error("Expected a calendar date");
  const closed = [];
  const reopened = [];
  const redirects = [];
  const review = [];
  const pages = {};
  const redirected = new Map();
  const next = programs.map((program) => {
    const check = checksById?.[program.id];
    if (!check) return program;
    const gone = check.httpStatus === 404 || check.httpStatus === 410;
    // Both counters stop at two: that is the most the next run needs, and a
    // higher number would change the status file every day for no reason.
    const consecutiveGone = gone
      ? Math.min(2, (Number(previousPages?.[program.id]?.consecutiveGone) || 0) + 1)
      : 0;
    const consecutiveOk =
      check.verdict === "ok"
        ? Math.min(2, (Number(previousPages?.[program.id]?.consecutiveOk) || 0) + 1)
        : 0;
    pages[program.id] = {
      verdict: check.verdict,
      httpStatus: check.httpStatus,
      consecutiveGone,
      consecutiveOk,
      ...(check.sameHost === false ? { offHost: true } : {}),
      checkedAt: today,
    };
    if (program.reviewReason) return program;

    // A clean read that lands on another page of the same site fixes the stored
    // link. A redirect to another host stays untouched for review.
    if (
      check.verdict === "ok" &&
      check.sameHost !== false &&
      typeof check.redirectedTo === "string" &&
      check.redirectedTo !== program.sourceUrl &&
      sameHostHttpsUrl(program.sourceUrl, check.redirectedTo)
    ) {
      redirects.push({ id: program.id, from: program.sourceUrl, to: check.redirectedTo });
      redirected.set(program.id, check.redirectedTo);
    }

    if (program.status === "open") {
      if (check.verdict === "says-closed" && check.sameHost === false) {
        review.push({
          id: program.id,
          reason: "page redirected to another host; closure left for review",
        });
        return program;
      }
      if (check.verdict === "says-closed") {
        const permanentWords = Array.isArray(check.permanentClosedWords)
          ? check.permanentClosedWords.filter((word) => typeof word === "string" && word)
          : [];
        const permanent = check.closedForGood === true || permanentWords.length > 0;
        const reason = permanent
          ? `${CLOSED_FOR_GOOD_REASON}${permanentWords.length ? ` (${permanentWords[0]})` : ""}`
          : CLOSED_BY_PAGE_REASON;
        closed.push({ id: program.id, reason });
        if (permanent) {
          review.push({
            id: program.id,
            reason: `${reason}; removed automatically if still closed after ${CLOSED_REMOVE_YEARS} years`,
          });
        }
        return {
          ...program,
          status: "closed",
          closedOn: today,
          closedReason: reason,
          ...(permanent ? { closureType: "permanent" } : {}),
        };
      }
      if (gone && consecutiveGone >= 2) {
        const reason = `funder page returned HTTP ${check.httpStatus} on two checks`;
        closed.push({ id: program.id, reason });
        return { ...program, status: "closed", closedOn: today, closedReason: reason };
      }
      if (gone) {
        review.push({
          id: program.id,
          reason: `funder page returned HTTP ${check.httpStatus} once; keeping the row open until the next check`,
        });
        return program;
      }
      if (check.verdict !== "ok") {
        review.push({
          id: program.id,
          reason:
            check.verdict === "blocked"
              ? `funder page blocked the automated read${check.httpStatus ? ` (HTTP ${check.httpStatus})` : ""}; confirm in a browser`
              : `page check: ${check.verdict}${check.httpStatus ? ` (HTTP ${check.httpStatus})` : ""}`,
        });
      }
      return program;
    }

    if (program.status === "closed") {
      // Annual rows return through the opening calendar, not a page rewrite.
      if (program.openRecursAnnually === true) return program;
      // A page that says the program is closed for good stays closed. The
      // owner reviews it and the lifecycle removes it after three years.
      if (program.closureType === "permanent") return program;
      if (check.verdict !== "ok" || check.sameHost === false) return program;
      // One clean read is not enough: a redirect or a changed page can briefly
      // look like the old program page. Reopen only after two in a row.
      if (consecutiveOk < 2) {
        if (isPageClosure(program)) {
          review.push({
            id: program.id,
            reason: "funder page is readable again; confirming once more before reopening",
          });
        }
        return program;
      }

      const storedClose = validDay(String(program.closeDate ?? "").slice(0, 10))
        ? String(program.closeDate).slice(0, 10)
        : null;
      const storedWindowStillValid =
        program.isRolling === true || (storedClose !== null && storedClose >= today);
      const newCloseDate =
        validDay(check.newCloseDate ?? "") && check.newCloseDate >= today
          ? check.newCloseDate
          : null;

      if (isPageClosure(program) && storedWindowStillValid) {
        reopened.push({ id: program.id, reason: "funder page is readable again" });
        return {
          ...withoutClosure(program),
          status: "open",
          checkedOn: today,
        };
      }
      if (newCloseDate) {
        reopened.push({ id: program.id, reason: `page states a new close date ${newCloseDate}` });
        return {
          ...withoutClosure(program),
          status: "open",
          closeDate: newCloseDate,
          deadline: `Applications close ${formatLongDate(newCloseDate)}`,
          isRolling: false,
          checkedOn: today,
        };
      }
      if (check.rolling === true) {
        reopened.push({ id: program.id, reason: "page states rolling intake" });
        const { closeDate, ...rest } = withoutClosure(program);
        return {
          ...rest,
          status: "open",
          isRolling: true,
          deadline: "Rolling",
          checkedOn: today,
        };
      }
      return program;
    }

    return program;
  });
  const updatedPrograms = next.map((program) => {
    const target = redirected.get(program.id);
    return target ? { ...program, sourceUrl: target } : program;
  });
  for (const [id, target] of redirected) {
    if (pages[id]) pages[id].redirectedTo = target;
  }
  return { programs: updatedPrograms, closed, reopened, redirects, review, pages };
}

/**
 * Give closed rows that predate the lifecycle a start date for the removal
 * clock. A missing date is stamped with today, never backdated from a guess.
 */
export function ensureClosedDates(programs, today) {
  if (!validDay(today)) throw new Error("Expected a calendar date");
  let changed = false;
  const next = programs.map((program) => {
    if (program?.status !== "closed") return program;
    if (validDay(String(program.closedOn ?? "").slice(0, 10))) return program;
    changed = true;
    return { ...program, closedOn: today };
  });
  return { programs: next, changed };
}

/**
 * Remove rows that have been closed for more than three years. Annual rows
 * stay so the opening calendar can show their expected next opening.
 */
export function removeLongClosedPrograms(
  programs,
  today,
  { years = CLOSED_REMOVE_YEARS } = {},
) {
  if (!validDay(today)) throw new Error("Expected a calendar date");
  const cutoff = yearsBefore(today, years);
  const removed = [];
  const kept = [];
  for (const program of programs) {
    if (program?.status !== "closed" || program.openRecursAnnually === true) {
      kept.push(program);
      continue;
    }
    const closedDay = String(program.closedOn ?? "").slice(0, 10);
    if (validDay(closedDay) && closedDay <= cutoff) {
      removed.push({
        id: program.id,
        title: program.title ?? program.id,
        closedOn: closedDay,
        closedReason: program.closedReason ?? "",
      });
      continue;
    }
    kept.push(program);
  }
  return { programs: kept, removed };
}

/**
 * Closed rows a person should research before removal: every row closed for
 * good, and every other closed row that has been closed for more than a year.
 */
export function grantResearchList(programs, today) {
  if (!validDay(today)) throw new Error("Expected a calendar date");
  const oneYearAgo = yearsBefore(today, CLOSED_RESEARCH_YEARS);
  const items = [];
  for (const program of programs) {
    if (program?.status !== "closed" || program.openRecursAnnually === true) continue;
    const closedDay = String(program.closedOn ?? "").slice(0, 10);
    const closedOn = validDay(closedDay) ? closedDay : null;
    const permanent =
      program.closureType === "permanent" ||
      String(program.closedReason ?? "").startsWith(CLOSED_FOR_GOOD_REASON);
    if (permanent) {
      items.push({
        id: program.id,
        title: program.title ?? program.id,
        sourceUrl: program.sourceUrl ?? "",
        kind: "closed-for-good",
        closedOn,
        reason: program.closedReason || CLOSED_FOR_GOOD_REASON,
      });
      continue;
    }
    if (closedOn && closedOn <= oneYearAgo) {
      items.push({
        id: program.id,
        title: program.title ?? program.id,
        sourceUrl: program.sourceUrl ?? "",
        kind: "closed-over-a-year",
        closedOn,
        reason: `Closed ${closedOn}. Review it for removal or a new cycle.`,
      });
    }
  }
  return items.sort(
    (left, right) =>
      String(left.closedOn ?? "").localeCompare(String(right.closedOn ?? "")) ||
      left.title.localeCompare(right.title, "en") ||
      left.id.localeCompare(right.id),
  );
}

/**
 * Mark database rows closed when their stated close date has passed. Rolling
 * rows and rows already closed are left alone. The table write is a small
 * PATCH of ids; reads are paged so one large batch cannot hide expired rows.
 */
export async function closeExpiredSiteGrants({
  supabaseUrl,
  serviceRoleKey,
  today,
  nowIso = new Date().toISOString(),
  fetchImpl = fetch,
  dryRun = false,
}) {
  if (!validDay(today)) throw new Error("Expected a calendar date");
  const base = String(supabaseUrl ?? "").replace(/\/+$/u, "");
  if (!base || !serviceRoleKey)
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const headers = {
    apikey: serviceRoleKey,
    authorization: `Bearer ${serviceRoleKey}`,
    accept: "application/json",
  };
  const expired = [];
  const seen = new Set();
  for (let offset = 0; offset < 100_000; offset += 1000) {
    const url =
      `${base}/rest/v1/site_grants?select=id,close_date,status,is_rolling` +
      `&close_date=lt.${today}&status=neq.closed&or=(is_rolling.is.null,is_rolling.eq.false)` +
      `&limit=1000&offset=${offset}&order=id.asc`;
    const response = await fetchImpl(url, { headers });
    if (!response.ok) throw new Error(`site_grants read failed: HTTP ${response.status}`);
    const rows = await response.json();
    const list = Array.isArray(rows) ? rows : [];
    for (const row of list) {
      const closeDay = String(row?.close_date ?? "").slice(0, 10);
      if (!row?.id || seen.has(row.id)) continue;
      if (String(row.status ?? "").toLowerCase() === "closed") continue;
      if (row.is_rolling === true) continue;
      if (!validDay(closeDay) || closeDay >= today) continue;
      seen.add(row.id);
      expired.push(row.id);
    }
    if (list.length < 1000) break;
  }
  if (dryRun) return { closedIds: expired, dryRun: true };
  for (let index = 0; index < expired.length; index += 60) {
    const chunk = expired.slice(index, index + 60);
    const url = `${base}/rest/v1/site_grants?id=in.(${chunk.join(",")})`;
    const response = await fetchImpl(url, {
      method: "PATCH",
      headers: {
        ...headers,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify({ status: "closed", updated_at: nowIso }),
    });
    if (!response.ok) throw new Error(`site_grants update failed: HTTP ${response.status}`);
  }
  return { closedIds: expired, dryRun: false };
}

/** Insert or update live rows written by the watchlist recheck. */
export async function upsertSiteGrant({
  supabaseUrl,
  serviceRoleKey,
  rows,
  removedIds = loadRemovedGrantIds(),
  fetchImpl = fetch,
}) {
  const base = String(supabaseUrl ?? "").replace(/\/+$/u, "");
  if (!base || !serviceRoleKey)
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  const list = filterRemovedGrants(Array.isArray(rows) ? rows : [rows], removedIds);
  for (let index = 0; index < list.length; index += 200) {
    const response = await fetchImpl(`${base}/rest/v1/site_grants?on_conflict=id`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        authorization: `Bearer ${serviceRoleKey}`,
        "content-type": "application/json",
        prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(list.slice(index, index + 200)),
    });
    if (!response.ok) throw new Error(`site_grants upsert failed: HTTP ${response.status}`);
  }
}

/**
 * Decide whether a due watchlist program may return to the live directory from
 * its own page. It must be the funder's own site, state an award and a future
 * deadline, say a business may apply, and offer an application route of its
 * own. Otherwise it stays on the watchlist with a plain reason.
 */
/**
 * Database rows the daily lifecycle watches on the funder's own page.
 *
 * Federal notices, curated leads and owner scans are excluded: federal rows
 * follow the Grants.gov extract, and the other sources have their own sync.
 */
export const LIVE_ROW_SOURCES = Object.freeze([
  "state_scout",
  "local_program_crawler",
  "community_foundation_crawler",
  "state_portal_crawler",
  "playwright_script",
  "web_discovery",
  "california_grants_portal",
  "watchlist_recheck",
]);
export const MAX_LIVE_ROW_CHECKS = 120;

/**
 * Choose the open live rows to read today: never-checked first, then the rows
 * whose last page check is oldest. Capped so one run stays inside its budget.
 */
export function selectLiveWatchRows(
  rows,
  { previousPages = {}, today, limit = MAX_LIVE_ROW_CHECKS } = {},
) {
  const eligible = (Array.isArray(rows) ? rows : []).filter(
    (row) =>
      row?.id &&
      String(row.status ?? "").toLowerCase() === "open" &&
      LIVE_ROW_SOURCES.includes(String(row.source_system ?? "")) &&
      /^https:\/\//u.test(String(row.portal_url ?? "")),
  );
  const checkedAt = (row) => String(previousPages?.[row.id]?.checkedAt ?? "");
  return eligible
    .sort((left, right) => {
      const leftChecked = checkedAt(left);
      const rightChecked = checkedAt(right);
      if (leftChecked !== rightChecked) return leftChecked.localeCompare(rightChecked);
      const leftUpdated = String(left.updated_at ?? "");
      const rightUpdated = String(right.updated_at ?? "");
      if (leftUpdated !== rightUpdated) return leftUpdated.localeCompare(rightUpdated);
      return String(left.id).localeCompare(String(right.id));
    })
    .slice(0, Math.max(0, Math.floor(Number(limit) || 0)));
}

/**
 * Turn one live-row page check into the next check state and a closure decision.
 *
 * Only the funder's own page closes a row: clear closed wording, or HTTP
 * 404/410 on two checks in a row. A refusal, a timeout or a title that no
 * longer matches is left open for review, never treated as closure.
 */
export function livePageDecision(previous, check, { today } = {}) {
  const previousGone = Number(previous?.consecutiveGone) || 0;
  const gone = check?.httpStatus === 404 || check?.httpStatus === 410;
  const consecutiveGone = gone ? Math.min(2, previousGone + 1) : 0;
  const page = {
    verdict: String(check?.verdict ?? "unreachable"),
    httpStatus: Number(check?.httpStatus) || 0,
    consecutiveGone,
    checkedAt: today ?? null,
  };
  if (check?.verdict === "says-closed" && check.sameHost !== false) {
    return { page, close: true, reason: "funder page says applications are closed" };
  }
  if (check?.verdict === "says-closed") {
    return { page, close: false, reason: "page redirected to another host; closure left for review" };
  }
  if (gone && consecutiveGone >= 2) {
    return {
      page,
      close: true,
      reason: `funder page returned HTTP ${check.httpStatus} on two checks`,
    };
  }
  if (gone) {
    return {
      page,
      close: false,
      reason: `funder page returned HTTP ${check.httpStatus} once; keeping the row open until the next check`,
    };
  }
  return { page, close: false, reason: null };
}

export function watchlistPromotion({ entry, html, url, nowIso = new Date().toISOString() }) {
  const rawUrl = String(url ?? entry?.sourceUrl ?? "");
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "no funder page link" };
  }
  if (parsed.protocol !== "https:") return { ok: false, reason: "link is not HTTPS" };
  const host = parsed.hostname.toLowerCase().replace(/^www\./u, "");
  if (isNoiseSearchHost(host) || WATCHLIST_AGGREGATOR_HOSTS.test(host)) {
    return { ok: false, reason: "page is not the funder's own site" };
  }
  const verdict = verifyProgramPage(html, rawUrl, nowIso);
  if (!verdict.ok) return { ok: false, reason: verdict.reason };
  const text = pageText(html);
  if (!WATCHLIST_BUSINESS_ELIGIBLE.test(text)) {
    return { ok: false, reason: "page does not say a business may apply" };
  }
  if (WATCHLIST_NONPROFIT_ONLY.test(text)) {
    return { ok: false, reason: "page says only nonprofit organizations may apply" };
  }
  if (!eligibilityFromPage(text).includes("for_profit")) {
    return { ok: false, reason: "page does not say a for-profit business may apply" };
  }
  const scope = deriveGeographicScope({ url: rawUrl, host, title: verdict.title, text });
  if (scope.basis.startsWith("no geography named")) {
    return { ok: false, reason: "page does not state where the program applies" };
  }
  const amount = amountFromPage(text);
  if (!(amount.max >= 500)) return { ok: false, reason: "page states no award amount" };
  const deadline = deadlineFromPage(text, nowIso);
  if (!deadline) return { ok: false, reason: "page states no future deadline" };
  const row = programPageToSiteGrant({
    page: html,
    url: rawUrl,
    host,
    situation: { key: "watchlist", search: entry?.title ?? "", keywords: [entry?.title ?? ""] },
    nowIso,
  });
  if (!row) return { ok: false, reason: "page did not pass the program check" };
  if (row.directory_only === true) {
    return { ok: false, reason: "page has no application route of its own" };
  }
  const problem = admissionProblem(row);
  if (problem) return { ok: false, reason: problem };
  return { ok: true, row: { ...row, source_system: WATCHLIST_PROMOTED_SOURCE } };
}

function normalizedSnapshotValue(value, key) {
  if (Array.isArray(value)) {
    const items = value.map((item) => normalizedSnapshotValue(item));
    // A federal eligibility list is a set, so its order is not a content change.
    return key === "eligible_entity_types" ? items.map(String).sort() : items;
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      // A row's checked date is a stamp, like the top-level checkedDate.
      if (childKey === "checked_on") continue;
      out[childKey] = normalizedSnapshotValue(childValue, childKey);
    }
    return out;
  }
  return value;
}

function snapshotContent(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return snapshot ?? null;
  const content = normalizedSnapshotValue(snapshot);
  delete content.generatedAt;
  delete content.today;
  delete content.checkedDate;
  // Input row count is not public content; rows, hubs and pages carry what is shown.
  delete content.liveRows;
  return content;
}

/**
 * True when a rebuilt public snapshot differs in public content. Build stamps
 * (generatedAt, today, checkedDate), row checked_on dates and the input liveRows
 * count alone are not a change.
 */
export function snapshotContentChanged(previousSnapshot, nextSnapshot) {
  if (!previousSnapshot) return nextSnapshot != null;
  return !isDeepStrictEqual(snapshotContent(previousSnapshot), snapshotContent(nextSnapshot));
}

function sortedIds(list) {
  return (Array.isArray(list) ? list : [])
    .map((item) => (typeof item === "string" ? item : (item?.id ?? item?.rowId ?? "")))
    .filter(Boolean)
    .sort();
}

/**
 * The part of the lifecycle status that future runs and the public site care
 * about: grants that changed, watchlist results, and the two-check counters
 * that can close an open row or reopen a closed row. Timestamps, page-check
 * dates, review items and extra clean reads on open rows are left out.
 */
function statusDecisionState(status, programs = []) {
  const programStatus = new Map((programs ?? []).map((program) => [program?.id, program?.status]));
  const pages = {};
  for (const id of Object.keys(status?.pages ?? {}).sort()) {
    const page = status.pages[id] ?? {};
    const rowStatus = programStatus.get(id);
    const verdict = String(page.verdict ?? "");
    if (rowStatus === "closed") {
      pages[id] = { verdict, consecutiveOk: Number(page.consecutiveOk) || 0 };
    } else if (rowStatus === "open") {
      pages[id] = { verdict, consecutiveGone: Number(page.consecutiveGone) || 0 };
    } else if (rowStatus === undefined) {
      pages[id] = {
        verdict,
        consecutiveGone: Number(page.consecutiveGone) || 0,
        consecutiveOk: Number(page.consecutiveOk) || 0,
      };
    }
  }
  const watchlist = status?.watchlist ?? {};
  const livePages = {};
  for (const id of Object.keys(status?.livePages ?? {}).sort()) {
    const page = status.livePages[id] ?? {};
    if (page.verdict === "says-closed" || Number(page.consecutiveGone) > 0) {
      livePages[id] = {
        verdict: String(page.verdict ?? ""),
        consecutiveGone: Number(page.consecutiveGone) || 0,
      };
    }
  }
  const reviews = (Array.isArray(status?.reviewItems) ? status.reviewItems : [])
    .map((item) => `${item?.id ?? ""}:${item?.reason ?? ""}`)
    .sort();
  return {
    closedByDate: sortedIds(status?.closedByDate),
    closedByPage: sortedIds(status?.closedByPage),
    reopened: sortedIds(status?.reopened),
    removed: sortedIds(status?.removed),
    closedForGood: sortedIds(status?.closedForGood),
    reviews,
    dbClosed: sortedIds(status?.dbClosed),
    dbSyncSkipped: Boolean(status?.dbSyncSkipped),
    liveClosed: sortedIds(status?.liveWatch?.closed),
    livePages,
    watchlist: {
      admitted: sortedIds(watchlist.admitted),
      results: (Array.isArray(watchlist.results) ? watchlist.results : []).map(
        (result) =>
          `${result?.id ?? ""}:${result?.outcome ?? ""}:${result?.rowId ?? ""}:${result?.reason ?? ""}`,
      ),
    },
    pages,
  };
}

/** True when the next lifecycle status has a change that the next run needs. */
export function statusNeedsWrite(previousStatus, nextStatus, programs = []) {
  if (
    !previousStatus ||
    typeof previousStatus !== "object" ||
    Array.isArray(previousStatus) ||
    Object.keys(previousStatus).length === 0
  ) {
    return true;
  }
  return !isDeepStrictEqual(
    statusDecisionState(previousStatus, programs),
    statusDecisionState(nextStatus, programs),
  );
}
