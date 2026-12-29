#!/usr/bin/env node
/**
 * Nightly crawl of local, county and community-foundation program pages.
 *
 * Every source is the funder's own page (see local-foundation-sources.mjs), so the
 * row this writes carries what the page says today: the closing date, the award
 * amount, the applicant types and the application route. A page that prints
 * neither a date nor an amount still becomes a row a business can prepare
 * against, but it never gets an invented deadline or a guessed award.
 *
 * The geography comes from the registry — the source *is* the City of Madison's
 * facade program — so the row is stored as a Madison, WI city program with
 * `states: ["WI"]`, not as a national one. That is the whole point: a state's
 * applicant should see its own city's money, and a founder in another state
 * should not.
 *
 * Each source is isolated: a page that blocks, skips admission or stops
 * answering keeps its previous rows from the snapshot, is listed as a warning
 * and review item, and cannot empty another funder's rows or fail the whole
 * nightly sync. Only a database write failure or a crawl that restored no rows
 * at all fails the run.
 *
 * Flags: --dry-run prints the rows; --source=<id> crawls one source.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fetchWithRetry, htmlToLines } from "./state-portal-crawlers.mjs";
import { extractRequiredDocuments } from "../supabase/functions/_shared/required-documents.mjs";
import { fetchContentText } from "./search-client.mjs";
import { LOCAL_FOUNDATION_SOURCES, duplicateSourceProblems } from "./local-foundation-sources.mjs";
import { isSourceDue, readLedger, recordSourceRun, writeLedger } from "./grant-source-ledger.mjs";
import {
  admissionProblem,
  amountFromPage,
  deadlineFromPage,
  eligibilityFromPage,
} from "../supabase/functions/_shared/funder-discovery.mjs";
import {
  deleteRemovedSiteGrantsWithClient,
  filterRemovedGrants,
  loadRemovedGrantIds,
} from "./removed-grants.mjs";
import {
  businessEligible,
  findDeadline,
  firstParagraph,
  isRolling,
  parseAward,
  parseStatedDate,
  statusOf,
} from "./state-parsers/sc.mjs";
import { deadlineHasPassed, normalizeGrantRecord } from "./iowa-grant-normalizer.mjs";
import { dedupeFunderPages } from "./funder-page-duplicates.mjs";
import { isRepayableGrant } from "../supabase/functions/_shared/repayable-policy.mjs";
import {
  eligibilityQuoteFromText,
  gateGrantRow,
  writeHeldState,
} from "./grant-admission-gate.mjs";
import { writeTrackedSnapshot } from "./tracked-state.mjs";

export const SOURCE_SYSTEMS = Object.freeze({
  local: "local_program_crawler",
  foundation: "community_foundation_crawler",
});

const SNAPSHOT_PATH = path.resolve(process.cwd(), ".github/local-foundation-snapshot.json");

function decode(value) {
  return String(value ?? "")
    .replace(/&#(\d{2,5});/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]{2,5});/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&#8217;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** The page's own heading, with the site's name trimmed off the title fallback. */
export function programTitle(html) {
  const raw = String(html ?? "");
  const heading = /<h1[^>]*>([\s\S]*?)<\/h1>/iu.exec(raw);
  const fromHeading = heading ? decode(heading[1].replace(/<[^>]+>/g, " ")) : "";
  if (fromHeading.length >= 8 && fromHeading.length <= 150) return fromHeading;
  const title = /<title[^>]*>([\s\S]*?)<\/title>/iu.exec(raw);
  if (!title) return "";
  return decode(
    title[1]
      .replace(/<[^>]+>/g, " ")
      .split(/\s+[|–—]\s+/u)[0]
      .trim(),
  ).slice(0, 150);
}

/** The date shapes a program page writes, month-name or numeric, with a year. */
const DATE_TEXT =
  "(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}\\/\\d{1,2}\\/\\d{4}";

/**
 * Closing dates phrased the way city pages phrase them, which the shared parsers
 * miss because they look for a "Deadline" heading. "Applications are open
 * through …", "Applications close …" and "open July 1 – July 15, 2026" all state
 * one; each needs its own words before the date counts as evidence.
 */
const CLOSING_PHRASES = [
  new RegExp(
    `\\bapplications?\\b[^.]{0,60}?\\b(?:open|accepted|accepting)\\b[^.]{0,30}?\\b(?:through|thru|until)\\b[^.]{0,30}?(${DATE_TEXT})`,
    "iu",
  ),
  new RegExp(
    `\\bapplications?\\b[^.]{0,60}?\\b(?:due|close|closes|closing)\\b[^.]{0,30}?(${DATE_TEXT})`,
    "iu",
  ),
  new RegExp(
    `\\bround\\b[^.]{0,60}?\\b(?:open|accepts?|accepting)\\b[^.]{0,40}?(${DATE_TEXT})\\s*(?:–|-|—|to|through)\\s*(${DATE_TEXT})`,
    "iu",
  ),
  // "The CRA is accepting grant applications from Oct. 1, 2026 - May 28, 2027":
  // a dated window closes on its second date.
  new RegExp(
    `\\baccepting\\b[^.]{0,60}?\\bapplications?\\b[^.]{0,40}?\\b(?:from|between)\\b[^.]{0,20}?(${DATE_TEXT})\\s*(?:–|-|—|to|through|until)\\s*(${DATE_TEXT})`,
    "iu",
  ),
  // "Applications ... can be dropped off at the city building by 4pm on January
  // 29, 2027" states a closing date in the submission sentence.
  new RegExp(
    `\\bapplications?\\b[^.]{0,80}?\\b(?:dropped off|submitted|received|filed|mailed)\\b[^.]{0,30}?\\bby\\b[^.]{0,20}?(${DATE_TEXT})`,
    "iu",
  ),
];

/**
 * A page often breaks one sentence over two lines ("THE CRA IS ACCEPTING GRANT
 * APPLICATIONS" / "from Oct. 1, 2026 - May 28, 2027"). Join a line with the next
 * only when it does not end a sentence, so two unrelated statements never share
 * a date.
 */
function candidateLines(lines) {
  const texts = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    texts.push(line);
    const next = lines[index + 1];
    if (next && !/[.!?]\s*$/u.test(line.trim())) texts.push(`${line} ${next}`);
  }
  return texts;
}

/** A closing date the page ties to its application window, as YYYY-MM-DD. */
export function deadlineFromLines(lines) {
  for (const line of candidateLines(lines)) {
    for (const phrase of CLOSING_PHRASES) {
      const match = phrase.exec(line);
      if (!match) continue;
      // A range closes on its second date, never its opening date.
      const value = parseStatedDate(match[2] ?? match[1] ?? "");
      if (value) return value;
    }
  }
  return null;
}

function slugFromUrl(url) {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return (
      (parts.at(-1) ?? "program")
        .toLowerCase()
        .replace(/\.(?:aspx|html?|php)$/u, "")
        .replace(/[^a-z0-9]+/gu, "-")
        .replace(/^-|-$/gu, "")
        .slice(0, 60) || "program"
    );
  } catch {
    return "program";
  }
}

/**
 * One crawled page as a `site_grants` row. Pure, so the honesty rules are
 * testable without the network: a deadline only when the page states one, an
 * amount only when the page states one, and the registry's city/state as the
 * program's geography.
 */
export function toLocalSiteGrant({ source, html, now = new Date() }) {
  const lines = htmlToLines(html);
  const text = lines.join(" ");
  if (!businessEligible(lines)) return { skip: "page does not describe a business program" };
  const eligibilityQuote = eligibilityQuoteFromText(lines.join("\n")) ?? "";

  // A few funder pages put the city's name in the <h1> instead of the program's,
  // so the registry names those programs explicitly.
  const title = source.title ?? programTitle(html);
  if (!title || title.length < 8) return { skip: "no usable title" };

  const labelled = findDeadline(lines);
  const printed =
    labelled?.date ?? deadlineFromLines(lines) ?? deadlineFromPage(text, now.toISOString());
  // A page that says it is closed, or prints a date that has passed, is a closed
  // row: it keeps no deadline, because a past date is not an opportunity.
  const isClosed = printed ? deadlineHasPassed(printed, now) : statusOf(lines, null) === "closed";
  const closeDate = isClosed ? null : printed;
  const rolling = isClosed ? false : isRolling(lines);

  const award = parseAward(lines);
  const fallbackAward = award ? null : amountFromPage(text);
  const amount =
    award ??
    (fallbackAward && fallbackAward.max > 0
      ? { floor: fallbackAward.min, ceiling: fallbackAward.max }
      : null);
  // A local row is actionable only when the page states an award amount and a
  // closing window (or rolling intake). Anything less stays a directory lead
  // with the missing fact written on the row, never a guessed date or amount.
  const missing = [];
  if (!amount || !(amount.ceiling > 0)) missing.push("the page prints no single award amount");
  if (!closeDate && !rolling) missing.push("the page prints no closing window");
  if (source.multiProgram === true) {
    missing.push("the page lists several separate grant programs");
  }
  const directoryOnly = missing.length > 0;
  const leadReason = directoryOnly ? missing.join("; ") : null;

  const day = now.toISOString().slice(0, 10);
  const place = source.city
    ? `${source.city}, ${source.state}`
    : source.county
      ? `${source.county}, ${source.state}`
      : source.state;
  const facts = [
    closeDate ? `closes ${closeDate}` : "no closing date printed on the page",
    amount
      ? amount.floor > 0
        ? `awards of $${amount.floor.toLocaleString("en-US")} to $${amount.ceiling.toLocaleString("en-US")}`
        : `awards up to $${amount.ceiling.toLocaleString("en-US")}`
      : "no award amount printed on the page",
  ].join("; ");
  const description = firstParagraph(lines);
  const summary = [
    `Live page checked ${day}:`,
    description || title,
    `deadline and amount read from the funder's page on ${day} — ${facts}.`,
    `This program serves ${place}.`,
    leadReason ? `Listed as a lead only: ${leadReason}.` : "",
    "Confirm the current cycle and eligibility on the funder's page before applying.",
  ]
    .filter(Boolean)
    .join(" ");

  const id = `${source.kind === "foundation" ? "foundation" : "local"}-${source.id}-${slugFromUrl(source.url)}`;
  const restriction = source.city ? "city" : source.county ? "county" : "state";
  const row = {
    id,
    pool_tier: source.kind === "foundation" ? "foundation" : "state_territory",
    grant_tier: source.kind === "foundation" ? "Foundation" : "Local",
    title,
    funder_name: source.funder,
    funder: source.funder,
    funder_type: source.funderType,
    award_floor: amount?.floor ?? 0,
    award_ceiling: amount?.ceiling ?? 0,
    amount_min: amount?.floor ?? 0,
    amount_max: amount?.ceiling ?? 0,
    min_months_in_business: null,
    eligible_states: [source.state],
    states: [source.state],
    application_time_minutes: null,
    deadline: closeDate ?? (rolling ? "Rolling" : "Check Current Cycle"),
    open_date: null,
    close_date: closeDate,
    is_rolling: rolling,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: eligibilityFromPage(text),
    demographic_set_asides: [],
    demographic_tags: [],
    requires_strict_demographic: false,
    required_documents: extractRequiredDocuments(lines.join("\n")),
    stage_tags: ["0_plus", "all_stages"],
    geographic_restriction: restriction,
    geographic_scope: {
      level: source.city || source.county ? "local_county" : "state_specific",
      allowedStates: [source.state],
      ...(source.city ? { allowedCities: [source.city] } : {}),
      ...(source.county ? { allowedCounties: [source.county] } : {}),
      admission: {
        eligibilityQuote,
        checkedAt: now.toISOString(),
        ...(leadReason ? { leadReason } : {}),
      },
    },
    application_method: "online_portal",
    direct_apply_url: source.url,
    official_application_url: source.url,
    portal_url: source.url,
    source_solicitation_url: source.url,
    is_free_to_apply: true,
    // Actionable only when the page states the amount and the window; otherwise
    // a lead with the missing fact recorded above.
    directory_only: directoryOnly,
    status: directoryOnly ? "unknown" : "open",
    summary_text: summary,
    prerequisites: [
      `Program serves ${place}`,
      closeDate
        ? `Page printed ${closeDate}; confirm it is still open`
        : rolling
          ? "Page offers rolling applications; confirm the current cycle"
          : "No closing date printed; confirm the current cycle",
      amount
        ? "Award size was read from the page; confirm the current round"
        : "Award size was not printed on the page",
      ...(leadReason ? [`Lead only: ${leadReason}`] : []),
    ],
    source_system: SOURCE_SYSTEMS[source.kind === "foundation" ? "foundation" : "local"],
    source_external_id: `${source.id}:${source.url}`,
    last_synced_at: now.toISOString(),
    updated_at: now.toISOString(),
  };

  const problem = admissionProblem(row);
  if (problem) return { skip: `admission: ${problem}` };
  if (isRepayableGrant({ id: row.id, title: row.title, summaryText: row.summary_text })) {
    return { skip: "reads as a repayable or dilutive program" };
  }
  if (!isClosed) {
    // A local page enters the live table only with a quoted business sentence
    // and a stated place. The quote is kept as evidence on the row.
    const gate = gateGrantRow(row, { now });
    if (!gate.admitted) {
      if (gate.verdict === "reject") {
        return { skip: `admission: ${gate.reasons.join("; ")}`, rejected: true, rejectedId: row.id };
      }
      return {
        skip: `admission: ${gate.reasons.join("; ")}`,
        held: {
          id: row.id,
          title: row.title,
          funder: row.funder_name,
          url: row.portal_url,
          state: source.state,
          source: SOURCE_SYSTEMS[source.kind === "foundation" ? "foundation" : "local"],
          reasons: gate.reasons,
        },
      };
    }
  }
  return {
    row: normalizeGrantRecord(row, { isClosed, now }),
    // The row exactly as the admission gate saw it; tests assert on this rather
    // than the stored shape, where close_date is an ISO timestamp.
    raw: row,
    status: isClosed ? "closed" : closeDate ? "dated" : "undated",
  };
}

/**
 * A funder that blocks automated reads (403), rate-limits us (429) or is down for
 * maintenance (503) is not a broken crawl: the row it already has is still the
 * best thing we know. Report it as a warning and keep the previous row instead
 * of failing a whole night's run for one site.
 */
const BLOCKED_STATUSES = new Set([403, 429, 503]);

function parseCrawledHtml(source, html, now) {
  const result = toLocalSiteGrant({ source, html, now });
  if (result.skip)
    return {
      rows: [],
      skipped: 1,
      warning: `${source.id}: ${result.skip}`,
      ...(result.held ? { held: [result.held] } : {}),
      ...(result.rejected ? { rejected: true, rejectedId: result.rejectedId ?? null } : {}),
    };
  return { rows: [result.row], skipped: 0, warning: null, status: result.status };
}

/**
 * A city firewall can refuse or drop a direct read from the runner. The search
 * reader holds the same public page text, so use it as a fallback before giving
 * up on the source. The text is wrapped as HTML so the same parser runs on it.
 */
async function readerHtml(url) {
  const text = await fetchContentText({ url });
  if (!text) return "";
  return `<html><head><title></title></head><body>${text}</body></html>`;
}

async function crawlSource(source, { fetchImpl = fetch, now = new Date() } = {}) {
  let response = null;
  let fetchError = null;
  try {
    response = await fetchWithRetry(source.url, { attempts: 2, timeout: 25_000, fetchImpl });
  } catch (error) {
    fetchError = error;
  }
  if (!response || BLOCKED_STATUSES.has(response.status)) {
    const viaReader = await readerHtml(source.url);
    if (viaReader) return parseCrawledHtml(source, viaReader, now);
    if (response) return { rows: [], skipped: 0, blocked: response.status };
    throw fetchError ?? new Error(`${source.url} could not be read`);
  }
  if (!response.ok) throw new Error(`${source.url} returned HTTP ${response.status}`);
  const direct = parseCrawledHtml(source, await response.text(), now);
  if (direct.rows.length > 0) return direct;
  // Some city sites answer 200 with a cookie or navigation shell. Try the
  // reader's copy of the same public page before accepting a hold or skip.
  const viaReader = await readerHtml(source.url);
  if (viaReader) {
    const fromReader = parseCrawledHtml(source, viaReader, now);
    if (fromReader.rows.length > 0) return fromReader;
  }
  return direct;
}

function readSnapshot() {
  try {
    const raw = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

/**
 * Crawl one local or foundation source and keep its previous rows when the
 * page blocks us, skips admission or stops answering. A single bad source is a
 * warning and a review item; it never fails the whole nightly sync.
 */
export async function crawlOneSource({
  source,
  previousRows = [],
  crawl = crawlSource,
  now = new Date(),
  dryRun = false,
  ledger = null,
  ledgerBase = null,
} = {}) {
  const kept = Array.isArray(previousRows) ? previousRows : [];
  try {
    const outcome = await crawl(source, { now });
    const freshRows = outcome.rows?.length ?? 0;
    if (outcome.blocked) {
      const reason = `refused automated reads with HTTP ${outcome.blocked}`;
      console.warn(
        `::warning::${source.id} ${reason}; ${kept.length ? `keeping ${kept.length} row(s) from the previous snapshot` : "no previous row to keep"}.`,
      );
      if (!dryRun && ledger && ledgerBase) {
        recordSourceRun(ledger, {
          ...ledgerBase,
          outcome: { status: "blocked", rowsFound: 0, message: `HTTP ${outcome.blocked}` },
        });
      }
      return {
        source,
        rows: kept,
        status: kept.length ? "kept" : "blocked",
        review: { id: source.id, reason, keptRows: kept.length },
        held: [],
      };
    }
    let rows = Array.isArray(outcome.rows) ? outcome.rows : [];
    let status = outcome.status ?? "kept";
    let review = null;
    if (rows.length === 0) {
      const reason = outcome.warning ?? "produced no usable row this run";
      if (Array.isArray(outcome.held) && outcome.held.length > 0) {
        // The page was read cleanly and did not pass the strict gate: the row
        // leaves the live table instead of being kept from the old snapshot.
        console.warn(`::warning::${source.id} ${reason}; held and removed from the live table.`);
        review = { id: source.id, reason, keptRows: 0 };
        return { source, rows: [], held: outcome.held, status: "held", review };
      }
      if (outcome.rejected) {
        // The funder's own page rules out a for-profit business (or a past
        // cycle): the row leaves the table and is not kept as a hold.
        console.warn(`::warning::${source.id} ${reason}; rejected and removed from the live table.`);
        review = { id: source.id, reason, keptRows: 0 };
        return {
          source,
          rows: [],
          held: [],
          rejectedId: outcome.rejectedId ?? null,
          status: "rejected",
          review,
        };
      }
      if (kept.length > 0) {
        console.warn(
          `::warning::${source.id} ${reason}; keeping ${kept.length} rows from the previous snapshot for review.`,
        );
        rows = kept;
        status = "kept";
      } else {
        console.warn(`::warning::${source.id} ${reason}; no previous row to keep.`);
      }
      review = { id: source.id, reason, keptRows: kept.length };
    } else if (outcome.warning) {
      console.warn(`${source.id}: ${outcome.warning}`);
    }
    if (!dryRun && ledger && ledgerBase) {
      recordSourceRun(ledger, {
        ...ledgerBase,
        outcome: {
          status: "ok",
          rowsFound: freshRows,
          rowsAdmitted: freshRows,
          message: review?.reason ?? outcome.warning,
        },
      });
    }
    console.log(`${source.id}: ${rows.length} row(s), ${status}.`);
    return { source, rows, status, review, held: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(
      `::warning::${source.id} could not be crawled: ${message}; ${kept.length ? `keeping ${kept.length} rows from the previous snapshot for review` : "no previous row to keep"}.`,
    );
    if (!dryRun && ledger && ledgerBase) {
      recordSourceRun(ledger, {
        ...ledgerBase,
        outcome: { status: "error", rowsFound: 0, message },
      });
    }
    return {
      source,
      rows: kept,
      status: kept.length ? "kept" : "missing",
      review: { id: source.id, reason: message, keptRows: kept.length },
      held: [],
    };
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const onlySource = (process.argv.find((arg) => arg.startsWith("--source=")) ?? "").split("=")[1];
  const problems = duplicateSourceProblems();
  if (problems.length > 0) {
    console.error(`::error::Source registry is invalid: ${problems.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  const now = new Date();
  const force = Boolean(onlySource) || process.argv.includes("--force");
  const ledger = readLedger();
  const snapshot = readSnapshot();
  const previous = snapshot.sources && typeof snapshot.sources === "object" ? snapshot.sources : {};
  const allSources = onlySource
    ? LOCAL_FOUNDATION_SOURCES.filter((source) => source.id === onlySource)
    : LOCAL_FOUNDATION_SOURCES;
  if (allSources.length === 0) {
    console.error(`::error::No source matches --source=${onlySource}`);
    process.exitCode = 1;
    return;
  }
  const skippedNotDue = allSources
    .filter((source) => !force && !isSourceDue(ledger.sources[`local:${source.id}`], now))
    .map((source) => source.id);
  const sources = allSources.filter(
    (source) => force || isSourceDue(ledger.sources[`local:${source.id}`], now),
  );
  if (sources.length === 0) {
    console.log(JSON.stringify({ ok: true, skippedNotDue }));
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, "db_sync_skipped=false\n");
    }
    return;
  }

  const results = [];
  const reviews = [];
  for (const source of sources) {
    const ledgerId = `local:${source.id}`;
    const ledgerBase = {
      id: ledgerId,
      kind: "local",
      label: source.funder,
      state: source.state,
      url: source.url,
      host: (() => {
        try {
          return new URL(source.url).hostname.replace(/^www\./u, "");
        } catch {
          return null;
        }
      })(),
      now,
    };
    const result = await crawlOneSource({
      source,
      previousRows: previous[source.id]?.rows ?? [],
      now,
      dryRun,
      ledger,
      ledgerBase,
    });
    if (result.review) reviews.push(result.review);
    results.push(result);
  }
  if (!dryRun) writeLedger(ledger);

  const removedIds = loadRemovedGrantIds();
  const rows = filterRemovedGrants(
    results.flatMap((result) => result.rows),
    removedIds,
  );
  const heldEntries = results
    .flatMap((result) => result.held ?? [])
    .filter((entry) => !removedIds.has(entry.id));
  const rejectedIds = results
    .map((result) => result.rejectedId)
    .filter((id) => Boolean(id) && !removedIds.has(id));
  const dated = rows.filter((row) => row.close_date).length;
  const withAmount = rows.filter((row) => Number(row.award_ceiling) > 0).length;
  const actionable = rows.filter((row) => row.directory_only === false).length;
  const leads = rows.filter((row) => row.directory_only === true).length;
  const summary = {
    sources: results.length,
    skippedNotDue: skippedNotDue.length,
    rows: rows.length,
    actionable,
    leads,
    held: heldEntries.length,
    rejected: rejectedIds.length,
    dated,
    withAmount,
    review: reviews.length,
  };

  if (dryRun) {
    console.log(
      JSON.stringify(
        { ok: true, dryRun: true, ...summary, review: reviews, rows: rows.slice(0, 5) },
        null,
        2,
      ),
    );
    return;
  }

  if (rows.length === 0) {
    console.error(
      "::error::No local or foundation rows were crawled or restored this run; nothing was written. Check the warnings above and the source pages.",
    );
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
        ...summary,
      }),
    );
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, "db_sync_skipped=true\n");
    }
    return;
  }

  const require = createRequire(import.meta.url);
  const { createClient } = require("@supabase/supabase-js");
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (rows.length > 0) {
    const { error } = await supabase.from("site_grants").upsert(rows, { onConflict: "id" });
    if (error) {
      console.error(`::error::Local/foundation database write failed: ${error.message}`);
      process.exitCode = 1;
      return;
    }
  }
  try {
    await deleteRemovedSiteGrantsWithClient(supabase, removedIds);
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }

  // Rows that do not pass the strict gate leave the live table; the hold file
  // keeps the title, link and reason so nothing is lost. Rejected rows are
  // removed too and are not kept as holds.
  const heldIds = [...new Set([...heldEntries.map((entry) => entry.id), ...rejectedIds])];
  for (let index = 0; index < heldIds.length; index += 100) {
    const { error } = await supabase
      .from("site_grants")
      .delete()
      .in("id", heldIds.slice(index, index + 100));
    if (error) {
      console.error(`::error::Held local-row cleanup failed: ${error.message}`);
      process.exitCode = 1;
    }
  }
  writeHeldState(heldEntries, {
    now,
    admittedIds: [...new Set([...rows.map((row) => row.id), ...rejectedIds])],
  });

  // The discovery web pass can reach these same funder pages through search. The
  // page is the identity, so the row this crawl just read survives and the
  // discovery copy of it is removed.
  let dedupe = null;
  try {
    dedupe = await dedupeFunderPages(supabase);
  } catch (error) {
    console.error(`::warning::Funder-page dedupe failed: ${error.message}`);
  }

  const sourcesSnapshot = { ...previous };
  for (const result of results) {
    const sourceRows = filterRemovedGrants(result.rows, removedIds);
    if (sourceRows.length === 0) {
      if (result.status === "held" || result.status === "rejected") {
        delete sourcesSnapshot[result.source.id];
      }
      continue;
    }
    sourcesSnapshot[result.source.id] = {
      funder: result.source.funder,
      place: result.source.city
        ? `${result.source.city}, ${result.source.state}`
        : (result.source.county ?? result.source.state),
      url: result.source.url,
      count: sourceRows.length,
      rows: sourceRows,
    };
  }
  writeTrackedSnapshot(
    SNAPSHOT_PATH,
    {
      syncedAt: now.toISOString(),
      ...summary,
      reviewItems: reviews,
      sources: sourcesSnapshot,
    },
    {
      // These counts describe the sources due in this run; the rows are the content.
      ignoreKeys: ["skippedNotDue", "rows", "dated", "withAmount", "review"],
      ignoreText: [
        /Live page checked \d{4}-\d{2}-\d{2}:/g,
        /read from the funder's page on \d{4}-\d{2}-\d{2}/g,
      ],
    },
  );

  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, "db_sync_skipped=false\n");
  }
  console.log(JSON.stringify({ ok: true, ...summary, review: reviews, dedupe }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
