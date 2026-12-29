#!/usr/bin/env node
/**
 * Recheck verified national programs and import them into site_grants.
 *
 * Each registry entry names the funder's own rules page. The live page decides
 * the current amount and closing date; a row is written only when the page
 * still states every evidence phrase, a future closing date, an award amount,
 * and an eligibility sentence that the strict gate accepts.
 *
 * Run from the weekly workflow after the daily crawl and before full web
 * discovery, so discovery sees the owned page and skips a duplicate.
 *
 * Flags: --dry-run prints what would be written without touching the database.
 */
import fs from "node:fs";
import path from "node:path";
import {
  NATIONAL_PROGRAM_SOURCES,
  duplicateNationalSourceProblems,
} from "./national-program-sources.mjs";
import {
  amountFromPage,
  deadlineFromPage,
  pastDeadlineFromPage,
  rollingFromText,
} from "../supabase/functions/_shared/funder-discovery.mjs";
import { gateGrantRow, quoteSupportsBusiness } from "./grant-admission-gate.mjs";
import { htmlToLines } from "./state-portal-crawlers.mjs";
import { fetchContentText } from "./search-client.mjs";
import { normalizeGrantRecord } from "./iowa-grant-normalizer.mjs";
import { funderPageKey } from "./funder-page-duplicates.mjs";

const REPORT_PATH = path.resolve(process.cwd(), "reports/national-program-sync.json");
const SOURCE_SYSTEM = "national_program_registry";
const DISCOVERY_SYSTEMS = ["web_discovery", "usaspending_discovery", "propublica_foundations"];
const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readPage(url) {
  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { accept: "text/html,application/xhtml+xml", "user-agent": UA },
      signal: AbortSignal.timeout(25_000),
    });
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && (!type || /text\/html|application\/xhtml/iu.test(type))) {
      return await response.text();
    }
  } catch {
    // Fall through to the search reader below.
  }
  const text = await fetchContentText({ url });
  return text ? `<html><head><title></title></head><body>${text}</body></html>` : "";
}

function quoteFromLines(lines, needle) {
  const target = String(needle ?? "").toLowerCase();
  const index = lines.findIndex((line) => line.toLowerCase().includes(target));
  if (index < 0) return "";
  let quote = lines[index];
  const previous = lines[index - 1] ?? "";
  if (previous.length <= 120 && /\b(?:must|shall|need to)\s*:?\s*$/iu.test(previous)) {
    quote = `${previous} ${quote}`;
  }
  return `${quote.replace(/[;.\s]+$/u, "")}.`;
}

function money(value) {
  return `$${Number(value).toLocaleString("en-US")}`;
}

/** Build one site_grants row from a live page, or explain why it is skipped. */
export function buildNationalRow({ source, html, now = new Date() }) {
  const nowIso = now.toISOString();
  const day = nowIso.slice(0, 10);
  const lines = htmlToLines(html);
  const text = lines.join("\n");
  if (text.length < 400) return { skip: "page too small to judge" };
  if (
    /\b(?:applications? (?:are |is )?(?:now )?closed|no longer accepting|not currently accepting)\b/iu.test(
      text,
    )
  ) {
    return { skip: "page says applications are closed" };
  }
  const lower = text.toLowerCase();
  for (const phrase of source.evidence) {
    if (!lower.includes(String(phrase).toLowerCase())) {
      return { skip: `page no longer states: ${phrase}` };
    }
  }
  const past = pastDeadlineFromPage(text, nowIso);
  if (past) return { skip: `closing date has passed (${past})` };
  // A monthly or rolling program proves its intake with rolling wording on
  // the rules page; the row stays open with no fixed closing date.
  const rolling = source.rolling === true && rollingFromText(text);
  const deadline = rolling ? null : deadlineFromPage(text, nowIso);
  if (!deadline && !rolling) return { skip: "no future closing date printed on the page" };
  const amountText = source.amountNeedle
    ? (lines.find((line) => line.toLowerCase().includes(source.amountNeedle.toLowerCase())) ?? "")
    : text;
  const amount = amountFromPage(amountText);
  if (!(amount.max > 0)) return { skip: "no award amount printed on the page" };
  const amountFloor = source.fixedAmount ? amount.max : amount.min;
  const quote = quoteFromLines(lines, source.quoteNeedle);
  if (!quote) return { skip: "eligibility sentence not found on the page" };
  if (!quoteSupportsBusiness(quote)) {
    return { skip: "eligibility sentence does not show a business may apply" };
  }

  const facts = `${deadline ? `closes ${deadline}` : "rolling or monthly intake"}; ${
    amountFloor === amount.max
      ? `awards of ${money(amount.max)}`
      : amountFloor > 0
        ? `awards of ${money(amountFloor)} to ${money(amount.max)}`
        : `awards up to ${money(amount.max)}`
  }`;
  const summary =
    `Live page checked ${day}: ${source.summary} ` +
    `Deadline and amount read from the funder's page on ${day} — ${facts}. ` +
    `Geography: ${source.geography.basis}. ` +
    "Confirm the current cycle and eligibility on the funder's page before applying.";
  const row = {
    id: source.id,
    pool_tier: source.poolTier ?? "foundation",
    grant_tier: source.grantTier ?? "Foundation",
    title: source.title,
    funder: source.funder,
    funder_name: source.funder,
    funder_type: source.funderType,
    award_floor: amountFloor,
    award_ceiling: amount.max,
    amount_min: amountFloor,
    amount_max: amount.max,
    min_months_in_business: null,
    eligible_states: ["ALL"],
    states: ["ALL"],
    application_time_minutes: null,
    deadline: deadline ?? "Rolling",
    open_date: null,
    close_date: deadline,
    is_rolling: rolling,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: source.eligibility,
    demographic_set_asides: source.demographicSetAsides ?? [],
    demographic_tags: source.demographicSetAsides ?? [],
    requires_strict_demographic: Boolean(source.strictDemographic),
    required_documents: source.requiredDocuments ?? [],
    stage_tags: source.stageTags ?? ["0_plus", "all_stages"],
    geographic_restriction: source.geography.restriction,
    geographic_scope: {
      level: "national",
      allowedStates: source.geography.states ?? [],
      basis: source.geography.basis,
      admission: { eligibilityQuote: quote, checkedAt: nowIso },
    },
    application_method: "online_portal",
    direct_apply_url: source.applyUrl,
    official_application_url: source.applyUrl,
    portal_url: source.applyUrl,
    source_solicitation_url: source.pageUrl,
    guidelines_url: source.pageUrl,
    is_free_to_apply: true,
    directory_only: false,
    status: "open",
    summary_text: summary,
    prerequisites: [
      ...source.prerequisites,
      deadline
        ? `Page printed ${deadline}; confirm it is still open before applying`
        : "Page accepts rolling or monthly applications; confirm the current month before applying",
    ],
    extracted_prompts: [],
    rubric_criteria: [],
    extraction_status: "none",
    source_system: SOURCE_SYSTEM,
    source_external_id: `${source.id}:${source.pageUrl}`,
    last_synced_at: nowIso,
    updated_at: nowIso,
  };
  const gate = gateGrantRow(row, { now });
  if (!gate.admitted) return { skip: `admission: ${gate.reasons.join("; ")}` };
  return { row: normalizeGrantRecord(row, { now }) };
}

function writeReport(report) {
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

async function removeDiscoveryDuplicates(supabaseUrl, serviceKey, pageUrls) {
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const keys = new Set(pageUrls.map((url) => funderPageKey(url)).filter(Boolean));
  if (keys.size === 0) return 0;
  const response = await fetch(
    `${supabaseUrl}/rest/v1/site_grants?select=id,portal_url,source_system&source_system=in.(${DISCOVERY_SYSTEMS.join(",")})&limit=1000`,
    { headers },
  );
  if (!response.ok) return 0;
  const rows = await response.json();
  const duplicates = (Array.isArray(rows) ? rows : []).filter((row) =>
    keys.has(funderPageKey(row?.portal_url)),
  );
  for (let index = 0; index < duplicates.length; index += 100) {
    const ids = duplicates.slice(index, index + 100).map((row) => row.id);
    const filter = encodeURIComponent(`in.(${ids.join(",")})`);
    await fetch(`${supabaseUrl}/rest/v1/site_grants?id=${filter}`, {
      method: "DELETE",
      headers: { ...headers, Prefer: "return=minimal" },
    });
  }
  return duplicates.length;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const problems = duplicateNationalSourceProblems();
  if (problems.length > 0) {
    console.error(`::error::National program registry is invalid: ${problems.join(", ")}`);
    process.exitCode = 1;
    return;
  }
  const now = new Date();
  const results = [];
  const rows = [];
  for (const source of NATIONAL_PROGRAM_SOURCES) {
    const html = await readPage(source.pageUrl);
    const built = html ? buildNationalRow({ source, html, now }) : { skip: "page could not be read" };
    if (built.row) {
      rows.push(built.row);
      results.push({
        id: source.id,
        status: "imported",
        title: source.title,
        url: source.pageUrl,
        closeDate: built.row.close_date?.slice(0, 10) ?? null,
        isRolling: built.row.is_rolling === true,
        awardCeiling: built.row.award_ceiling,
      });
    } else {
      results.push({
        id: source.id,
        status: "failed",
        title: source.title,
        url: source.pageUrl,
        reason: built.skip,
      });
      console.warn(`::warning::${source.id}: ${built.skip}; existing row is left unchanged.`);
    }
    await sleep(250);
  }

  const failed = results.filter((result) => result.status !== "imported");
  const report = {
    ok: failed.length === 0,
    checkedAt: now.toISOString(),
    dryRun,
    checked: results.length,
    upserted: rows.length,
    failed: failed.map((result) => ({ id: result.id, reason: result.reason, url: result.url })),
    results,
  };

  if (dryRun) {
    console.log(JSON.stringify({ ...report, rows }, null, 2));
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL ?? "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!supabaseUrl || !serviceKey) {
    console.error("::error::SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
    process.exitCode = 1;
    return;
  }
  if (rows.length === 0) {
    writeReport(report);
    console.error("::error::No national program passed the live page check; nothing was written.");
    process.exitCode = 1;
    return;
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal",
  };
  const write = await fetch(`${supabaseUrl}/rest/v1/site_grants?on_conflict=id`, {
    method: "POST",
    headers,
    body: JSON.stringify(rows),
  });
  if (!write.ok) {
    const detail = await write.text().catch(() => "");
    console.error(
      `::error::National program database write failed: HTTP ${write.status} ${detail.slice(0, 200)}`,
    );
    process.exitCode = 1;
    return;
  }
  const removedDuplicates = await removeDiscoveryDuplicates(
    supabaseUrl,
    serviceKey,
    NATIONAL_PROGRAM_SOURCES.map((source) => source.pageUrl),
  ).catch(() => 0);
  report.upserted = rows.length;
  report.removedDiscoveryDuplicates = removedDuplicates;
  writeReport(report);
  console.log(
    JSON.stringify({
      ok: report.ok,
      checked: report.checked,
      upserted: report.upserted,
      failed: report.failed,
      removedDiscoveryDuplicates: removedDuplicates,
      rows: rows.map((row) => ({
        id: row.id,
        title: row.title,
        amount: [row.award_floor, row.award_ceiling],
        closeDate: row.close_date,
      })),
    }),
  );
  if (failed.length > 0) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
