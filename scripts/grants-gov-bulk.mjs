#!/usr/bin/env node
/**
 * Daily Grants.gov bulk ingest.
 *
 * Grants.gov publishes GrantsDBExtractYYYYMMDDv2.zip once a day (~04:40 US
 * Eastern) containing every posted opportunity. Reading the full extract once is
 * cheaper and more complete than querying the search API per user, and it gives
 * amounts, close dates and eligible-applicant codes in one pass.
 *
 * Only opportunities a small business or nonprofit can actually apply to are
 * kept: an eligibility code for small businesses, other for-profits, nonprofits,
 * tribal entities, or unrestricted. Procurement contracts and loan-like wording
 * are dropped, matching the app's non-dilutive rule.
 *
 * The extract uncompresses to hundreds of megabytes, so it is read line by line
 * and written in batches; loading it as one string would exceed Node's limit.
 *
 * A zero-row run is a failure, never a quiet success: an empty crawl means the
 * upstream format or the download broke, and the workflow must go red.
 */
import { execFileSync } from "node:child_process";
import { createReadStream, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { federalGeographicScope } from "../supabase/functions/_shared/federal-jurisdiction.mjs";
import { filterRemovedGrants } from "./removed-grants.mjs";

const BASE = "https://prod-grants-gov-chatbot.s3.amazonaws.com/extracts";
const RECORD_OPEN = /<(OpportunitySynopsisDetail_1_0|OpportunityForecastDetail_1_0)>/u;
const RECORD_CLOSE = /<\/(OpportunitySynopsisDetail_1_0|OpportunityForecastDetail_1_0)>/u;

/**
 * Grants.gov eligible-applicant codes this product can serve: nonprofits and
 * businesses that apply for themselves. The small-business code is 23; code 22
 * is a for-profit that is not a small business, and 13 is a nonprofit without
 * 501(c)(3) status. Getting 13 and 23 mixed up dropped every small-business-only
 * federal notice, including most DOD, USDA and HHS notices.
 *
 * Government, tribal and higher-education codes stay out. "Unrestricted" (99)
 * is kept only when the notice itself names small business, commerce or
 * commercialization; on its own it is dominated by research and institutional
 * programs that a shop cannot win.
 */
const ELIGIBLE_CODES = new Map([
  ["11", "nonprofit"],
  ["12", "nonprofit"],
  ["13", "nonprofit"],
  ["22", "for_profit"],
  ["23", "for_profit"],
]);

const BUSINESS_SIGNAL =
  /\b(small business(?:es)?|for[\s-]?profit|commerciali[sz](?:ation|e)|entrepreneur(?:s|ial)?|start[\s-]?up|SBIR|STTR|small manufacturer|minority business|women-owned|veteran-owned)\b/iu;

/** Contracts are procurement, not grants. */
const ALLOWED_INSTRUMENTS = new Set(["G", "CA", "O"]);

const LOAN_SIGNAL =
  /\b(loan|revolving|guarantee|guaranty|guarantor|royalt|equity investment|venture debt|recoverable grant|repayable)\b/iu;
const NEGATED_LOAN =
  /\b(no|not|never|without|cannot|may not|does not)\b[^.]{0,40}\b(loan|equity|repayable|royalt)/iu;

function decode(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, "$1")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&amp;/gu, "&")
    .replace(/\s+/gu, " ")
    .trim();
}

function tag(block, name) {
  const match = block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "u"));
  return match ? decode(match[1]) : "";
}

function tags(block, name) {
  return [...block.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "gu"))].map((match) =>
    decode(match[1]),
  );
}

function money(value) {
  const number = Number(String(value).replace(/[^0-9.]/gu, ""));
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function isoDate(value) {
  const text = (value ?? "").trim();
  // Extract dates are MMDDYYYY. Keep legacy ISO and delimited US dates.
  const us = /^(\d{2})([/-]?)(\d{2})\2(\d{4})$/u.exec(text);
  const iso =
    /^(\d{4})(-?)(\d{2})\2(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/u.exec(
      text,
    );
  const date =
    us && Number(us[1]) <= 12
      ? [us[4], us[1], us[3]].join("-")
      : iso && [iso[1], iso[3], iso[4]].join("-");
  if (!date || Number(date.slice(0, 4)) < 1900) return "";
  const ms = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date ? date : "";
}

/** One <Opportunity…> block into a plain record. */
export function parseRecord(block) {
  const id = tag(block, "OpportunityID");
  const title = tag(block, "OpportunityTitle");
  if (!id || !title) return null;
  const posted = tag(block, "PostDate") || tag(block, "PostingDate");
  const archived = tag(block, "ArchiveDate");
  return {
    estimatedOpen: isoDate(tag(block, "EstimatedSynopsisPostDate")),
    estimatedClose: isoDate(tag(block, "EstimatedSynopsisCloseDate")),
    closingNote: tag(block, "CloseDateExplanation"),
    hasCloseField: Boolean(
      tag(block, "CloseDate") || tag(block, "ClosingDate") || tag(block, "ResponseDate"),
    ),
    forecast: block.includes("<OpportunityForecastDetail_1_0>"),
    invalidDate: Boolean((posted && !isoDate(posted)) || (archived && !isoDate(archived))),
    id,
    title,
    number: tag(block, "OpportunityNumber"),
    agency: tag(block, "AgencyName") || tag(block, "AgencyCode"),
    agencyCode: tag(block, "AgencyCode"),
    summary: tag(block, "Description") || tag(block, "Synopsis"),
    postingDate: isoDate(posted),
    closingDate: isoDate(
      tag(block, "CloseDate") || tag(block, "ClosingDate") || tag(block, "ResponseDate"),
    ),
    archiveDate: isoDate(archived),
    awardFloor: money(tag(block, "AwardFloor")),
    awardCeiling: money(tag(block, "AwardCeiling")),
    instrument: tag(block, "FundingInstrumentType"),
    eligibleCodes: [...new Set(tags(block, "EligibleApplicants"))],
    categories: [...new Set(tags(block, "CategoryOfFundingActivity"))],
  };
}

/** Convenience for tests and small inputs; the ingest itself streams. */
export function parseBulkXml(xml) {
  const records = [];
  for (const match of xml.matchAll(
    /<(OpportunitySynopsisDetail_1_0|OpportunityForecastDetail_1_0)>([\s\S]*?)<\/\1>/gu,
  )) {
    const record = parseRecord(match[0]);
    if (record) records.push(record);
  }
  return records;
}

function fitsCatalogue(record) {
  if (!ALLOWED_INSTRUMENTS.has((record.instrument || "G").toUpperCase())) return false;
  const codes = record.eligibleCodes;
  const text = `${record.title} ${record.summary}`;
  const namedBusiness = codes.some((code) => ELIGIBLE_CODES.has(code));
  const unrestrictedBusiness = codes.includes("99") && BUSINESS_SIGNAL.test(text);
  if (!namedBusiness && !unrestrictedBusiness) return false;
  if (LOAN_SIGNAL.test(text) && !NEGATED_LOAN.test(text)) return false;
  // A single-source award or a notice of intent has no competition to enter.
  // It also has no closing date, so storing it would make it look rolling.
  if (
    /\b(?:single[- ]source|sole[- ]source|non[- ]competitive|notice of intent(?: to award)?|intends? to award|intention to (?:award|fund)|not a request for (?:proposals|applications)|no (?:applications|proposals) (?:are|will be) (?:accepted|solicited))\b/iu.test(
      text,
    )
  ) {
    return false;
  }
  return true;
}

// Preserve leads for a later check without treating an estimated date as a live call.
// A blank deadline alone never proves rolling intake. A superseded award can
// retain ongoing language, so require a reviewed notice and a current source cue.
function rollingConfirmed(record) {
  return (
    !record.hasCloseField &&
    !record.closingDate &&
    ((record.id === "362062" && /proposals accepted anytime/i.test(record.closingNote)) ||
      (record.id === "346815" && /accepted on an ongoing basis/i.test(record.closingNote)))
  );
}

export function windowFor(record, today) {
  if (!fitsCatalogue(record)) return "excluded";
  if (record.invalidDate) return "review";
  if (record.archiveDate && record.archiveDate < today) return "closed";
  if (record.forecast) {
    if (record.estimatedClose && record.estimatedClose < today) return "closed";
    return record.estimatedOpen &&
      record.estimatedOpen >= today &&
      (!record.estimatedClose || record.estimatedOpen <= record.estimatedClose)
      ? "forecast"
      : "review";
  }
  if (record.closingDate && record.closingDate < today) return "closed";
  if (record.postingDate > today) return "review";
  if (record.closingDate) return "open";
  return rollingConfirmed(record) ? "rolling" : "review";
}

export function isSmallBusinessOpportunity(record, today = new Date().toISOString().slice(0, 10)) {
  return ["open", "rolling"].includes(windowFor(record, today));
}

export function toSiteGrant(record, now = new Date().toISOString()) {
  const phase = windowFor(record, now.slice(0, 10));
  const forecast = phase === "forecast";
  const rolling = phase === "rolling";
  const entityTypes = [
    ...new Set(record.eligibleCodes.flatMap((code) => ELIGIBLE_CODES.get(code) ?? [])),
  ];
  const detail = `https://www.grants.gov/search-results-detail/${encodeURIComponent(record.id)}`;
  // Grants.gov has no geography column. Read the state, county or city the
  // notice itself names instead of marking every notice as national.
  const jurisdiction = federalGeographicScope({ title: record.title, summary: record.summary });
  return {
    id: `grantsgov-${record.id}`,
    pool_tier: "federal",
    grant_tier: "Federal",
    title: record.title,
    funder_name: record.agency || "U.S. federal agency",
    funder_type: "government",
    award_floor: record.awardFloor,
    award_ceiling: record.awardCeiling,
    min_months_in_business: null,
    eligible_states: jurisdiction?.allowedStates ?? [],
    application_time_minutes: 240,
    status: forecast ? "upcoming" : rolling || phase === "open" ? "open" : "unknown",
    deadline: forecast
      ? "Estimated opening " + record.estimatedOpen
      : rolling
        ? "Rolling – confirm availability with funder"
        : record.closingDate || "Check Grants.gov",
    open_date: (forecast ? record.estimatedOpen : record.postingDate) || null,
    close_date: (forecast ? record.estimatedClose : record.closingDate) || null,
    is_rolling: rolling,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: entityTypes.length ? entityTypes : ["for_profit"],
    demographic_set_asides: [],
    geographic_restriction: jurisdiction?.restriction ?? "national",
    geographic_scope: jurisdiction
      ? {
          level: jurisdiction.level,
          allowedStates: jurisdiction.allowedStates,
          ...(jurisdiction.allowedCities ? { allowedCities: jurisdiction.allowedCities } : {}),
          ...(jurisdiction.allowedCounties ? { allowedCounties: jurisdiction.allowedCounties } : {}),
        }
      : { level: "national", allowedStates: [] },
    application_method: "online_portal",
    direct_apply_url: detail,
    official_application_url: detail,
    portal_url: "https://www.grants.gov",
    source_solicitation_url: detail,
    is_free_to_apply: true,
    directory_only: !rolling && phase !== "open",
    summary_text: record.summary.slice(0, 4000),
    prerequisites: [],
    source_system: "grants.gov-bulk",
    source_external_id: record.id,
    last_synced_at: now,
    updated_at: now,
  };
}

async function downloadLatest(directory) {
  const candidates = [];
  for (let dayOffset = 0; dayOffset < 4; dayOffset += 1) {
    const stamp = new Date(Date.now() - dayOffset * 86_400_000)
      .toISOString()
      .slice(0, 10)
      .replace(/-/gu, "");
    candidates.push(`${BASE}/GrantsDBExtract${stamp}v2.zip`);
  }
  for (const url of candidates) {
    const response = await fetch(url);
    if (!response.ok) {
      console.warn(`[grants-gov-bulk] ${url} answered ${response.status}`);
      continue;
    }
    const file = path.join(directory, "extract.zip");
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    return { url, file };
  }
  throw new Error("No Grants.gov extract was available for today or the previous three days.");
}

async function streamRecords(xmlFile, onRecord) {
  let block = [];
  let inside = false;
  const lines = createInterface({ input: createReadStream(xmlFile), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!inside && RECORD_OPEN.test(line)) {
      inside = true;
      block = [];
    }
    if (!inside) continue;
    block.push(line);
    if (RECORD_CLOSE.test(line)) {
      inside = false;
      const record = parseRecord(block.join("\n"));
      if (record) await onRecord(record);
      block = [];
    }
  }
}

export function staleGrantIds(existingIds, keptIds) {
  const keep = new Set(keptIds);
  return existingIds.filter((id) => !keep.has(id));
}

/**
 * Remove rows from the previous daily extract that are no longer open. Upsert
 * alone leaves a closed or superseded notice in the table forever, which left
 * 31k stale notices behind and made old state-specific grants look current.
 */
async function pruneStale(rows, env) {
  const url = env["SUPABASE_URL"];
  const key = env["SUPABASE_SERVICE_ROLE_KEY"];
  const headers = { apikey: key, authorization: `Bearer ${key}` };
  const existing = [];
  for (let offset = 0; ; offset += 1000) {
    const response = await fetch(
      `${url}/rest/v1/site_grants?select=id&source_system=eq.grants.gov-bulk&order=id.asc&limit=1000&offset=${offset}`,
      { headers },
    );
    if (!response.ok) {
      throw new Error(`Could not list existing federal rows: ${response.status}`);
    }
    const page = await response.json();
    if (!Array.isArray(page) || page.length === 0) break;
    for (const row of page) if (typeof row.id === "string") existing.push(row.id);
    if (page.length < 1000) break;
  }
  const stale = staleGrantIds(existing, rows.map((row) => row.id));
  for (let index = 0; index < stale.length; index += 100) {
    const chunk = stale.slice(index, index + 100);
    const response = await fetch(
      `${url}/rest/v1/site_grants?id=in.(${chunk.map((id) => `"${id}"`).join(",")})`,
      { method: "DELETE", headers: { ...headers, prefer: "return=minimal" } },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Could not remove ${chunk.length} stale federal rows: ${response.status} ${detail.slice(0, 200)}`);
    }
  }
  return stale.length;
}

async function upsert(rows, env) {
  const url = env["SUPABASE_URL"];
  const key = env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key)
    throw new Error(
      "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required to write the directory.",
    );
  for (let index = 0; index < rows.length; index += 200) {
    const response = await fetch(`${url}/rest/v1/site_grants?on_conflict=id`, {
      method: "POST",
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(rows.slice(index, index + 200)),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Upsert failed at row ${index}: ${response.status} ${detail.slice(0, 300)}`);
    }
  }
}

export async function run({ env = process.env, now = new Date() } = {}) {
  const today = now.toISOString().slice(0, 10);
  const directory = mkdtempSync(path.join(tmpdir(), "grantsgov-"));
  try {
    const { url, file } = await downloadLatest(directory);
    execFileSync("unzip", ["-o", "-q", file, "-d", directory]);
    const xmlName = readdirSync(directory).find((name) => name.toLowerCase().endsWith(".xml"));
    if (!xmlName) throw new Error("The extract contained no XML file.");
    console.log(`[grants-gov-bulk] downloaded ${url} and read ${xmlName}`);

    let parsed = 0;
    // The extract carries an opportunity twice when it has both a synopsis and a
    // forecast block. PostgREST refuses an upsert batch that touches the same id
    // twice, so keep one row per opportunity (a synopsis always takes precedence).
    const byId = new Map();
    const posted = new Set();
    await streamRecords(path.join(directory, xmlName), (record) => {
      parsed += 1;
      if (record.forecast && posted.has(record.id)) return;
      if (!record.forecast) posted.add(record.id);
      const phase = windowFor(record, today);
      if (phase === "excluded" || phase === "closed") byId.delete(record.id);
      else byId.set(record.id, toSiteGrant(record, now.toISOString()));
    });
    const rows = filterRemovedGrants([...byId.values()]);
    console.log(
      `[grants-gov-bulk] parsed ${parsed} opportunities, kept ${rows.length} for small business and nonprofit applicants`,
    );

    // Loud failures: an empty parse means the format changed; an empty keep means
    // the filter or the upstream data broke. Neither may overwrite the directory.
    if (parsed === 0)
      throw new Error(
        "Parsed zero opportunities from the extract; the upstream format may have changed.",
      );
    if (!rows.some((row) => row.status === "open" && row.close_date))
      throw new Error("Kept zero opportunities; refusing to write an empty federal directory.");

    if (env["DRY_RUN"] === "1") {
      console.log("[grants-gov-bulk] DRY_RUN=1, not writing to Supabase");
      return { parsed, kept: rows.length, written: 0, pruned: 0 };
    }

    await upsert(rows, env);
    const pruned = await pruneStale(rows, env);
    console.log(
      `[grants-gov-bulk] upserted ${rows.length} federal opportunities, removed ${pruned} stale rows`,
    );
    return { parsed, kept: rows.length, written: rows.length, pruned };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (invokedDirectly) {
  run()
    .then((result) => console.log(`[grants-gov-bulk] done ${JSON.stringify(result)}`))
    .catch((error) => {
      console.error(`[grants-gov-bulk] FAILED: ${error instanceof Error ? error.message : error}`);
      process.exit(1);
    });
}
