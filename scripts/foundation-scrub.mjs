#!/usr/bin/env bun
/**
 * IRS 990 grantmaker scrub.
 *
 * The 990 data answers one question: who has money to give, and did they give
 * it this year. It does not reliably say whether the money reaches a small
 * business. A private foundation itemizes each grant and its purpose, so its
 * filing can show business giving. A public charity often files one aggregate
 * Schedule I row ("see attached schedule"), so its filing proves it gives but
 * not to whom.
 *
 * The run therefore has two gates:
 *   1. The filing must show real grants (and, for a private foundation, at
 *      least one grant for something a business can use).
 *   2. The funder's own page must say the programme is open now, a for-profit
 *      may apply, the amount, and the deadline or rolling intake. A quote from
 *      that page is kept as evidence and must appear on the page.
 *
 * Only a row that passes both gates is written to the owner's review file. The
 * feed never reads that file. The owner says yes before a row reaches the
 * directory table.
 *
 * Usage:
 *   bun scripts/foundation-scrub.mjs --state IA --kind public --max-batches 1 --per-batch 40
 *   bun scripts/foundation-scrub.mjs --state IA --kind private --batch 2026_TEOS_XML_07A
 *   bun scripts/foundation-scrub.mjs --state IA --check 0 --clean
 */

import { spawnSync } from "node:child_process";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const CACHE = join(ROOT, "data/irs");
const STAGING = join(CACHE, "staging");
const CANDS = join(ROOT, "src/data/foundation-candidates.json");
const DIRECTORY = join(ROOT, "src/data/grant-directory.json");
const IRS_SOI = "https://www.irs.gov/pub/irs-soi";
const IRS_XML = "https://apps.irs.gov/pub/epostcard/990/xml";
const BRAVE_URL = "https://api.search.brave.com/res/v1/web/search";

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const value = process.argv[index];
  if (value.startsWith("--")) {
    const next = process.argv[index + 1];
    args.set(value.slice(2), next && !next.startsWith("--") ? next : "true");
    if (next && !next.startsWith("--")) index += 1;
  }
}

const STATE = (args.get("state") ?? "IA").toUpperCase();
const KIND = args.get("kind") ?? "both"; // private | public | both
const CHECK = Number(args.get("check") ?? 3);
const MIN_ASSETS = Number(args.get("min-assets") ?? 1_000_000);
const MAX_BATCHES = Number(args.get("max-batches") ?? 1);
const PER_BATCH = Number(args.get("per-batch") ?? 40);
const ONLY_BATCH = args.get("batch") ?? "";
const CLEAN = args.get("clean") === "true";
const DRY = args.get("dry") === "true";
// History mode answers a different question: who did this grantmaker pay, and
// was the recipient a business. It reads up to three tax years of filings.
const HISTORY = args.get("history") === "true";
const TAX_SINCE = Number(args.get("tax-since") ?? 2023);
const INDEX_YEARS = (args.get("index-years") ?? "2024,2025,2026")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const DOWNLOADS = Number(args.get("downloads") ?? 0);

// A grant purpose that a business can use. Kept wide on purpose: this is a
// screen that decides what to read, not a verdict.
const BUSINESS =
  /small business|business|entrepreneur|startup|start-up|economic development|community development|workforce|job creation|job training|employment|microenterprise|commerce|industry|manufactur|retail|hospitality|farm|agricultur|revitaliz/iu;
const NOT_A_GRANT = /scholarship|tuition|student aid|conference|seminar/iu;
// Aggregator and social pages never count as the funder's own page.
const NOT_OWN =
  /irs\.gov|propublica|candid|guidestar|causeiq|instrumentl|grantwatch|grantstation|grantable|charitynavigator|foundationcenter|grantnav|990|opencorporates|facebook|linkedin|twitter|x\.com|youtube|instagram|tiktok/iu;
const GENERIC = new Set([
  "the",
  "and",
  "of",
  "inc",
  "family",
  "foundation",
  "fund",
  "trust",
  "charitable",
  "endowment",
  "iowa",
]);

function log(...parts) {
  console.log(...parts);
}

function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

async function download(url, path, maxAgeDays = 30) {
  if (existsSync(path)) {
    const ageDays = (Date.now() - statSync(path).mtimeMs) / 86_400_000;
    if (ageDays < maxAgeDays) return path;
  }
  const response = await fetch(url, {
    headers: { "User-Agent": "AutoGrant research (contact: owner@autogrant.ai)" },
    signal: AbortSignal.timeout(300_000),
  });
  if (!response.ok) throw new Error(`Download failed ${response.status}: ${url}`);
  writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  return path;
}

/** RFC 4180 style CSV to rows. The IRS files quote names with commas. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/u, ""));
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) {
    row.push(field.replace(/\r$/u, ""));
    if (row.some((value) => value !== "")) rows.push(row);
  }
  return rows;
}

function csvObjects(text) {
  const rows = parseCsv(text);
  const header = (rows.shift() ?? []).map((name) => name.trim());
  return rows.map((row) =>
    Object.fromEntries(header.map((name, index) => [name, row[index] ?? ""])),
  );
}

async function bmfTargets() {
  const path = join(CACHE, `eo_${STATE.toLowerCase()}.csv`);
  await download(`${IRS_SOI}/eo_${STATE.toLowerCase()}.csv`, path);
  const rows = csvObjects(readFileSync(path, "utf8"));
  const found = [];
  for (const row of rows) {
    if (row.SUBSECTION?.padStart(2, "0") !== "03") continue;
    const code = row.FOUNDATION?.padStart(2, "0");
    const assets = Number(row.ASSET_AMT || 0);
    if (!(assets >= MIN_ASSETS)) continue;
    const ntee = (row.NTEE_CD ?? "").trim();
    const isPrivate = code === "03" || code === "04";
    // Public grantmakers: foundation code 15 is a public charity in the BMF.
    // NTEE T20-T39 is grantmaking (community and corporate foundations), and
    // S20-S39 is community and economic development, where a business grant
    // usually lives. A school or a church (codes 10-12) also files a 990 but
    // does not take business applications.
    const isPublic = (code === "15" || code === "00") && /^(T[23]|S[23])/u.test(ntee);
    if (KIND === "private" && !isPrivate) continue;
    if (KIND === "public" && !isPublic) continue;
    if (KIND === "both" && !isPrivate && !isPublic) continue;
    found.push({
      ein: row.EIN.trim(),
      name: row.NAME.trim(),
      city: row.CITY.trim(),
      assets,
      ntee,
      kind: isPrivate ? "private" : "public",
    });
  }
  return found;
}

async function indexYear() {
  for (const year of ["2026", "2025", "2024"]) {
    const path = join(CACHE, `index_${year}.csv`);
    try {
      const response = await fetch(`${IRS_XML}/${year}/index_${year}.csv`, {
        method: "HEAD",
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) continue;
      await download(`${IRS_XML}/${year}/index_${year}.csv`, path, 7);
      return { year, path };
    } catch {
      // Try the year before.
    }
  }
  throw new Error("The IRS e-file index is not reachable.");
}

/** Every filing for the target EINs, newest tax period first. */
function targetFilings(path, eins) {
  const byEin = new Map();
  const rows = parseCsv(readFileSync(path, "utf8"));
  rows.shift();
  for (const row of rows) {
    const [, , ein, taxPeriod, , , type, , objectId, batch] = row;
    if ((type !== "990PF" && type !== "990") || !eins.has(ein)) continue;
    if (!byEin.has(ein)) byEin.set(ein, []);
    byEin.get(ein).push({ ein, taxPeriod, type, objectId, batch });
  }
  for (const list of byEin.values()) list.sort((a, b) => b.taxPeriod.localeCompare(a.taxPeriod));
  return byEin;
}

function zipEntries(zipPath) {
  const result = spawnSync("unzip", ["-Z1", zipPath], {
    maxBuffer: 128 * 1024 * 1024,
    encoding: "utf8",
  });
  if (result.status !== 0) return new Set();
  return new Set(
    result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith("_public.xml"))
      .map((line) =>
        line
          .split("/")
          .pop()
          .replace(/_public\.xml$/u, ""),
      ),
  );
}

function unzipEntry(zipPath, objectId) {
  const result = spawnSync("unzip", ["-p", zipPath, `${objectId}_public.xml`], {
    maxBuffer: 64 * 1024 * 1024,
    encoding: "utf8",
  });
  return result.status === 0 ? result.stdout : "";
}

function textOf(xml, tag) {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "u").exec(xml);
  if (!match) return "";
  return decode(
    match[1]
      .replace(/<[^>]*>/gu, " ")
      .replace(/\s+/gu, " ")
      .trim(),
  );
}

function decode(value) {
  return value
    .replace(/&amp;/gu, "&")
    .replace(/&quot;/gu, '"')
    .replace(/&apos;|&#39;/gu, "'")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">");
}

function grantsFromPrivate(xml) {
  const total = Number(textOf(xml, "TotalGrantOrContriPdDurYrAmt") || 0);
  const grants = [];
  const blocks =
    xml.match(/<GrantOrContributionPdDurYrGrp>[\s\S]*?<\/GrantOrContributionPdDurYrGrp>/gu) ?? [];
  for (const block of blocks) {
    const recipient =
      textOf(block, "RecipientPersonNm") ||
      textOf(block, "BusinessNameLine1Txt") ||
      textOf(block, "RecipientNameTxt");
    const amount = Number(textOf(block, "Amt") || 0);
    const purpose = textOf(block, "GrantOrContributionPurposeTxt");
    if (!recipient || !amount) continue;
    grants.push({
      recipient,
      amount,
      purpose,
      status: textOf(block, "RecipientFoundationStatusCd"),
      recipientEin: textOf(block, "RecipientEIN"),
      city: textOf(block, "CityNm"),
      state: textOf(block, "StateAbbreviationCd"),
    });
  }
  return { total, grants, itemized: true };
}

/**
 * Form 990 Schedule I. Some funders list every recipient and purpose, and some
 * file one "see attached schedule" line with the total. Both are honest; only
 * the first can prove business giving.
 */
function grantsFromPublic(xml) {
  const grants = [];
  let total = 0;
  const blocks = xml.match(/<RecipientTable>[\s\S]*?<\/RecipientTable>/gu) ?? [];
  for (const block of blocks) {
    const recipient = textOf(block, "BusinessNameLine1Txt") || textOf(block, "RecipientPersonNm");
    const amount = Number(textOf(block, "CashGrantAmt") || 0);
    const purpose = textOf(block, "PurposeOfGrantTxt");
    if (amount) total += amount;
    if (!recipient || !amount) continue;
    if (/see attached|various|multiple/iu.test(recipient)) continue;
    grants.push({
      recipient,
      amount,
      purpose,
      status: textOf(block, "RecipientFoundationStatusTxt"),
      recipientEin: textOf(block, "RecipientEIN"),
      city: textOf(block, "CityNm"),
      state: textOf(block, "StateAbbreviationCd"),
    });
  }
  const individualGroups =
    xml.match(/<GrantsOtherAsstToIndivInUSGrp>[\s\S]*?<\/GrantsOtherAsstToIndivInUSGrp>/gu) ?? [];
  for (const block of individualGroups) {
    const amount = Number(textOf(block, "CashGrantAmt") || 0);
    if (amount) total += amount;
  }
  return { total, grants, itemized: grants.length > 0 };
}

function normal(value) {
  return value
    .toLowerCase()
    .replace(/&/gu, " and ")
    .replace(/[^a-z0-9]+/gu, " ")
    .replace(/\b(the|inc|incorporated|foundation|fund|trust|charitable|endowment)\b/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function knownFunders() {
  const file = JSON.parse(readFileSync(DIRECTORY, "utf8"));
  const names = new Set();
  for (const program of file.programs) {
    names.add(normal(program.funderName ?? ""));
    names.add(normal(program.title ?? ""));
  }
  return names;
}

function slug(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "")
    .slice(0, 60);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return "";
  }
}

function plainPage(html) {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/giu, " ")
      .replace(/<style[\s\S]*?<\/style>/giu, " ")
      .replace(/<[^>]*>/gu, " "),
  )
    .replace(/\s+/gu, " ")
    .trim();
}

async function braveSearch(query) {
  const key = process.env.BRAVE_SEARCH_API_KEY?.trim();
  if (!key) throw new Error("BRAVE_SEARCH_API_KEY is missing.");
  const url = new URL(BRAVE_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("count", "8");
  url.searchParams.set("text_decorations", "false");
  const response = await fetch(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": key },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Brave answered ${response.status}.`);
  const body = await response.json();
  return (body.web?.results ?? []).map((result) => ({
    title: String(result.title ?? ""),
    url: String(result.url ?? ""),
  }));
}

async function readPage(url) {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 AutoGrant research" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain/iu.test(type)) return null;
    const html = await response.text();
    const text = plainPage(html).slice(0, 24_000);
    if (text.length < 400) return null;
    return { url, title: textOf(html, "title").slice(0, 160), text };
  } catch {
    return null;
  }
}

const NEWS =
  /news|newspaper|article|patch\.com|medium\.com|prnewswire|businesswire|globenewswire/iu;

function rareTokens(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/gu, " ")
    .split(/\s+/u)
    .filter(
      (word) =>
        word.length >= 4 &&
        !GENERIC.has(word) &&
        !/^(community|county|area|greater|regional)$/u.test(word),
    );
}

/**
 * A search result is the funder's own site only when that site's home page
 * names the funder. A newspaper article about the funder fails this test even
 * when its title repeats the name. The search asks for business money first,
 * because a general query lands on the funder's scholarship page.
 */
async function ownPage(funder) {
  const pages = await braveSearch(
    `"${funder.name}" small business grant application ${STATE} 2026`,
  );
  const tokens = rareTokens(funder.name);
  for (const candidate of pages
    .filter(
      (page) => /^https?:\/\//u.test(page.url) && !NOT_OWN.test(page.url) && !NEWS.test(page.url),
    )
    .slice(0, 3)) {
    let origin = "";
    try {
      origin = new URL(candidate.url).origin;
    } catch {
      continue;
    }
    const home = await readPage(origin);
    if (!home) continue;
    const haystack = `${home.title} ${home.text.slice(0, 240)}`.toLowerCase();
    const hits = tokens.filter((token) => haystack.includes(token));
    if (!hits.length) continue;
    if (candidate.url.replace(/\/$/u, "") === origin) return home;
    const page = await readPage(candidate.url);
    if (page) return page;
  }
  return null;
}

function quoteInPage(quote, pageText) {
  const clean = (value) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
  return clean(quote).length >= 12 && clean(pageText).includes(clean(quote));
}

async function judgePage(funder, page) {
  const { generateWithGemini } = await import("@/lib/ai/ai.server");
  const system = [
    "You read one grant funder's page for AutoGrant AI, a free product for US small businesses.",
    "The product adds a programme only when a for-profit US small business may apply. If the page names only students, nonprofits, churches or individuals, say so in who.",
    "Return one JSON object only, no markdown. Use only the page text. If a fact is not there, use null. Never guess.",
    'Shape: {"open":"open|closed|unknown","who":"for_profit|nonprofit|both|individual|unknown","awardMin":number|null,"awardMax":number|null,"deadline":"YYYY-MM-DD"|null,"rolling":true|false,"program":"short name"|null,"applyUrl":"https://..."|null,"summary":"one plain sentence for a founder","quote":"one sentence copied from the page","reason":"one short sentence"}',
    "open means the page says applications are accepted now, or gives a future deadline. A page with no date and no application form is unknown.",
    `Today is ${new Date().toISOString().slice(0, 10)}. A deadline before today is closed, even when the page says applications are accepted.`,
    "who means who may apply. for_profit means a business, company or LLC may apply.",
    "The quote must appear word for word in the page text, at most 25 words.",
  ].join("\n");
  const prompt = [
    `Funder: ${funder.name} (${funder.city}, ${STATE})`,
    `Page: ${page.url}`,
    `Title: ${page.title}`,
    "",
    "PAGE TEXT:",
    page.text.slice(0, 16_000),
  ].join("\n");
  const raw = await generateWithGemini(system, prompt);
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The page answer was not JSON.");
  const parsed = JSON.parse(raw.slice(start, end + 1));
  const quote = String(parsed.quote ?? "").trim();
  const min = Number(parsed.awardMin);
  const max = Number(parsed.awardMax);
  const applyUrl = typeof parsed.applyUrl === "string" ? parsed.applyUrl : "";
  const verdict = {
    open: ["open", "closed", "unknown"].includes(parsed.open) ? parsed.open : "unknown",
    who: ["for_profit", "nonprofit", "both", "individual", "unknown"].includes(parsed.who)
      ? parsed.who
      : "unknown",
    awardMin: Number.isFinite(min) && min > 0 ? min : null,
    awardMax: Number.isFinite(max) && max > 0 ? max : null,
    deadline: /^\d{4}-\d{2}-\d{2}$/u.test(String(parsed.deadline ?? "")) ? parsed.deadline : null,
    rolling: parsed.rolling === true,
    program: typeof parsed.program === "string" ? parsed.program.slice(0, 120) : null,
    summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, 300) : "",
    applyUrl,
    reason: String(parsed.reason ?? "").slice(0, 240),
    quote,
    quoteVerified: quoteInPage(quote, page.text),
    sourceUrl: page.url,
  };
  const applyOnPage =
    /^https?:\/\//u.test(applyUrl) &&
    (page.text.includes(applyUrl) || hostOf(applyUrl) === hostOf(page.url));
  // A deadline that has passed is closed, whatever the page still says. The
  // model reads the text; this check reads the calendar.
  const today = new Date().toISOString().slice(0, 10);
  verdict.expired = verdict.deadline !== null && verdict.deadline < today;
  verdict.ready =
    verdict.open === "open" &&
    !verdict.expired &&
    (verdict.who === "for_profit" || verdict.who === "both") &&
    verdict.quoteVerified &&
    verdict.awardMax !== null &&
    (verdict.deadline !== null || verdict.rolling === true) &&
    applyOnPage;
  if (verdict.expired && verdict.ready === false) {
    verdict.reason = `${verdict.reason} The stated deadline has passed.`.trim();
  }
  return verdict;
}

function candidateRow(row) {
  const check = row.openCheck;
  const title = check.program || `${row.name} grant`;
  return {
    id: `fnd-${row.ein}-${slug(title)}`.slice(0, 90),
    ein: row.ein,
    funder: row.name,
    title,
    summary: check.summary || "",
    amountMin: check.awardMin,
    amountMax: check.awardMax,
    deadline: check.deadline ?? (check.rolling ? "Rolling" : ""),
    isRolling: check.rolling,
    applyUrl: check.applyUrl,
    sourceUrl: check.sourceUrl,
    quote: check.quote,
    eligibility: `Open to for-profit businesses in ${STATE}, per the funder's page.`,
    checkedOn: row.checkedOn,
    state: STATE,
    grantRow: {
      id: `fnd-${row.ein}-${slug(title)}`.slice(0, 90),
      title,
      funder_name: row.name,
      funder_type: row.kind === "public" ? "nonprofit" : "private_foundation",
      pool_tier: "foundation",
      grant_tier: "Foundation",
      amount_min: check.awardMin,
      amount_max: check.awardMax,
      status: "open",
      deadline: check.deadline ?? "Rolling",
      close_date: check.deadline,
      is_rolling: check.rolling,
      eligible_entity_types: ["for_profit"],
      eligible_states: [STATE],
      states: [STATE],
      directory_only: false,
      summary_text: check.summary || "",
      direct_apply_url: check.applyUrl,
      source_solicitation_url: check.sourceUrl,
      geographic_scope: { level: "state_specific", allowedStates: [STATE] },
      geographic_restriction: "state",
      application_method: "online_portal",
      is_free_to_apply: true,
    },
  };
}

async function runPageChecks(rows) {
  for (const [index, row] of rows.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, 1_100));
    log(`Checking ${row.name} ...`);
    try {
      const page = await ownPage(row);
      if (!page) {
        row.openCheck = { open: "unknown", reason: "No funder page could be read.", ready: false };
      } else {
        row.openCheck = await judgePage(row, page);
      }
      row.status = row.openCheck.ready ? "ready_for_owner" : "not_confirmed";
    } catch (error) {
      row.openCheck = { open: "unknown", reason: error.message, ready: false };
      row.status = "not_confirmed";
    }
    log(
      `  ${row.name}: ${row.openCheck.open ?? "?"} / ${row.openCheck.who ?? "?"}` +
        `${row.openCheck.expired ? " / deadline passed" : ""} — ${row.openCheck.reason}`,
    );
  }
}

// --- History mode ---------------------------------------------------------
// Who did the grantmaker pay, and to whom? A private foundation reports each
// recipient with a foundation status code; a public charity reports the
// recipient's EIN. A charity code, or a name the IRS exempt list knows, means
// the money did not go to a business, and that grant is dropped.

/**
 * The legal forms a charity cannot take. A 501(c)(3) can be an Inc or a Corp,
 * so those names prove nothing; an LLC, an LLP or a professional corporation
 * exists to make money for its owners. Those endings are the strict test.
 */
const BUSINESS_NAME = /\b(llc|l\.l\.c\.?|llp|l\.l\.p\.?|pllc|p\.c\.?|lp|dba|d\/b\/a)\s*$/iu;

// A recipient name that says charity, government or a community body. The
// 990 data usually marks these; when it does not, the name still does.
const NONPROFIT_NAME =
  /foundation|associat|society|church|ministr|congregation|parish|diocese|school|college|universit|academy|hospital|clinic|health|museum|council|chamber|cooperative|co-op|district|authority|institute|charit|nonprofit|non-profit|rescue|library|senior|youth|community|club|league|scout|shelter|mission|symphony|theatre|theater|historical|center|village|inc\b.*\binc\b/iu;
const GOVERNMENT_NAME =
  /^(city|county|town|township|village|borough|state|commonwealth) of\b|school district|fire district|housing authority|department of|board of\b/iu;

const NAME_STOP = new Set([
  "the",
  "and",
  "of",
  "for",
  "inc",
  "llc",
  "corp",
  "company",
  "fund",
  "trust",
  "foundation",
  "charitable",
  "endowment",
  "association",
  "society",
]);

function nameKey(value) {
  const words = String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .split(" ")
    .filter((word) => word.length > 2 && !NAME_STOP.has(word));
  return words.slice(0, 2).join(" ");
}

/** Read the first `limit` fields of one CSV line. */
function csvFields(line, limit) {
  const out = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      out.push(field);
      if (out.length >= limit) return out;
      field = "";
    } else field += char;
  }
  out.push(field);
  return out;
}

/**
 * The IRS list of exempt organisations, as an EIN set and a two-word name key
 * set. A recipient that matches either one is a known charity, so its grant is
 * not a business grant. A near match on the first two name words counts as a
 * match on purpose: a false charity match only drops a row, a false business
 * match would publish one.
 */
async function exemptIndex(names, eins) {
  const wantedKeys = new Set(names.map(nameKey).filter(Boolean));
  const wantedEins = new Set(
    eins
      .map((ein) =>
        String(ein ?? "")
          .replace(/\D/gu, "")
          .padStart(9, "0"),
      )
      .filter(Boolean),
  );
  const foundEins = new Set();
  const foundKeys = new Set();
  let rows = 0;
  for (const name of ["eo1", "eo2", "eo3", "eo4"]) {
    const path = join(CACHE, `${name}.csv`);
    await download(`${IRS_SOI}/${name}.csv`, path, 60);
    const reader = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
    for await (const line of reader) {
      if (!line || line.startsWith("EIN,")) continue;
      const fields = csvFields(line, 28);
      const ein = (fields[0] ?? "").replace(/\D/gu, "").padStart(9, "0");
      if (ein.length === 9 && wantedEins.has(ein)) foundEins.add(ein);
      if (!wantedKeys.size) continue;
      // A name and the sort name can differ: "LEGION-AIRES DRUM AND BUGLE" is
      // filed as "COLTS DRUM & BUGLE". Either one counts as a charity match.
      for (const value of [fields[1], fields[27]]) {
        const key = nameKey(value);
        if (key && wantedKeys.has(key)) foundKeys.add(key);
      }
      rows += 1;
    }
  }
  return { foundEins, foundKeys, rows };
}

/** Read several members of one zip in a single call. Keyed by filer EIN. */
function unzipMany(zipPath, objectIds) {
  const result = spawnSync("unzip", ["-p", zipPath, ...objectIds.map((id) => `${id}_public.xml`)], {
    maxBuffer: 512 * 1024 * 1024,
    encoding: "utf8",
  });
  const out = new Map();
  if (result.status !== 0 || !result.stdout) return out;
  // The declaration spelling differs between filings, so split on any of it.
  for (const chunk of result.stdout.split(/<\?xml[^>]*\?>/u)) {
    if (!chunk.includes("<Return")) continue;
    const ein = /<Filer>[\s\S]{0,600}?<EIN>(\d{9})<\/EIN>/u.exec(chunk);
    if (ein) out.set(ein[1], chunk);
  }
  return out;
}

function isCharityRecipient(grant, evidence) {
  const status = String(grant.status ?? "")
    .trim()
    .toUpperCase();
  if (["PC", "PF", "POF", "SO"].includes(status)) return true;
  const ein = String(grant.recipientEin ?? "")
    .replace(/\D/gu, "")
    .padStart(9, "0");
  if (ein.length === 9 && evidence.foundEins.has(ein)) return true;
  const key = nameKey(grant.recipient);
  if (key && evidence.foundKeys.has(key)) return true;
  return false;
}

async function runHistory() {
  const targets = await bmfTargets();
  const funders = new Map(targets.map((target) => [target.ein, target]));
  log(
    `${targets.length} ${STATE} ${KIND} grantmakers at or above $${MIN_ASSETS.toLocaleString()} in the Business Master File.`,
  );

  // The index is 60-93 MB. Read it line by line: a whole-file parse runs the
  // process out of memory.
  const perFunder = new Map();
  for (const indexYear of INDEX_YEARS) {
    const path = join(CACHE, `index_${indexYear}.csv`);
    await download(`${IRS_XML}/${indexYear}/index_${indexYear}.csv`, path, 30);
    const reader = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
    let header = true;
    for await (const line of reader) {
      if (header) {
        header = false;
        continue;
      }
      if (!line) continue;
      const fields = csvFields(line, 10);
      if (fields.length < 10) continue;
      const [, , ein, taxPeriod, , , type, , objectId, batch] = fields;
      if ((type !== "990PF" && type !== "990") || !funders.has(ein)) continue;
      if (Number(String(taxPeriod).slice(0, 4)) < TAX_SINCE) continue;
      const filing = { ein, taxPeriod, type, objectId, batch, indexYear };
      // One filing per tax year per funder, newest first.
      if (!perFunder.has(ein)) perFunder.set(ein, new Map());
      const years = perFunder.get(ein);
      const year = String(taxPeriod).slice(0, 4);
      const current = years.get(year);
      if (!current || current.taxPeriod < filing.taxPeriod) years.set(year, filing);
    }
  }
  const byBatch = new Map();
  let wanted = 0;
  for (const years of perFunder.values()) {
    const list = [...years.values()]
      .sort((a, b) => String(b.taxPeriod).localeCompare(String(a.taxPeriod)))
      .slice(0, 3);
    for (const filing of list) {
      if (!byBatch.has(filing.batch)) byBatch.set(filing.batch, []);
      byBatch.get(filing.batch).push(filing);
      wanted += 1;
    }
  }
  const cached = new Set(
    readdirSync(CACHE)
      .filter((name) => name.endsWith(".zip"))
      .map((name) => name.replace(/\.zip$/u, "")),
  );
  const missing = [...byBatch.keys()]
    .filter((batch) => !cached.has(batch))
    .sort((a, b) => (byBatch.get(b)?.length ?? 0) - (byBatch.get(a)?.length ?? 0));
  log(
    `${wanted} filings in tax year ${TAX_SINCE} and later across ${byBatch.size} bundles; ${byBatch.size - missing.length} on disk.
` +
      `  Missing bundles by size: ${missing
        .slice(0, 6)
        .map((batch) => `${batch} (${byBatch.get(batch)?.length})`)
        .join(", ")}`,
  );

  let downloaded = 0;
  for (const batch of missing) {
    if (downloaded >= DOWNLOADS) break;
    const year = batch.slice(0, 4);
    const path = join(CACHE, `${batch}.zip`);
    try {
      log(`  Downloading ${batch} ...`);
      try {
        await download(`${IRS_XML}/${year}/${batch}.zip`, path, 3650);
      } catch {
        // Some 2024 index rows name the bundle in lower case.
        await download(`${IRS_XML}/${year}/${batch.toUpperCase()}.zip`, path, 3650);
      }
      downloaded += 1;
    } catch (error) {
      log(`  ${batch}: ${error.message}`);
    }
  }

  const grants = [];
  const readYears = new Map();
  let unreadFilings = 0;
  for (const [batch, list] of byBatch) {
    const zipPath = join(CACHE, `${batch}.zip`);
    if (!existsSync(zipPath)) {
      unreadFilings += list.length;
      continue;
    }
    const present = zipEntries(zipPath);
    const ids = [
      ...new Set(list.filter((item) => present.has(item.objectId)).map((item) => item.objectId)),
    ];
    unreadFilings += list.length - ids.length;
    for (let index = 0; index < ids.length; index += 16) {
      const found = unzipMany(zipPath, ids.slice(index, index + 16));
      for (const [ein, xml] of found) {
        const funder = funders.get(ein);
        if (!funder) continue;
        const taxPeriod = textOf(xml, "TaxPeriodEndDt");
        const year = Number(String(taxPeriod).slice(0, 4)) || 0;
        if (!year || year < TAX_SINCE) continue;
        if (!readYears.has(ein)) readYears.set(ein, new Set());
        readYears.get(ein).add(year);
        const parsed = xml.includes("<GrantOrContributionPdDurYrGrp>")
          ? grantsFromPrivate(xml)
          : grantsFromPublic(xml);
        for (const grant of parsed.grants) {
          grants.push({ ...grant, funderEin: ein, year, taxPeriod });
        }
      }
    }
    log(`  ${batch}: ${ids.length} filings opened.`);
  }

  const evidence = await exemptIndex(
    grants.map((grant) => grant.recipient),
    grants.map((grant) => grant.recipientEin),
  );
  log(
    `Read ${grants.length} grant rows from ${readYears.size} funders; the IRS exempt list has ${evidence.rows.toLocaleString()} organisations.`,
  );

  const history = new Map();
  for (const grant of grants) {
    const funder = funders.get(grant.funderEin);
    if (!funder) continue;
    if (!history.has(grant.funderEin)) {
      history.set(grant.funderEin, {
        ...funder,
        years: new Set(),
        business: [],
        grantsSeen: 0,
      });
    }
    const entry = history.get(grant.funderEin);
    entry.years.add(grant.year);
    entry.grantsSeen += 1;
    if (isCharityRecipient(grant, evidence)) continue;
    const purpose = String(grant.purpose ?? "");
    const recipient = String(grant.recipient ?? "").trim();
    if (NONPROFIT_NAME.test(recipient) || GOVERNMENT_NAME.test(recipient)) continue;
    // The recipient must be a company form a charity cannot take. This drops
    // charities, schools, governments and individuals in one step.
    if (!BUSINESS_NAME.test(recipient)) continue;
    // Two levels of proof. A Schedule I payee reports its EIN, so an EIN the
    // IRS exempt list does not hold is strong evidence of a business. A
    // private foundation reports only a status code and a name, so its row is
    // possible, not proven.
    const recipientEin = String(grant.recipientEin ?? "")
      .replace(/\D/gu, "")
      .padStart(9, "0");
    const strong = recipientEin.length === 9 && !evidence.foundEins.has(recipientEin);
    entry.business.push({
      year: grant.year,
      recipient,
      amount: grant.amount,
      purpose,
      city: grant.city,
      state: grant.state,
      proof: strong ? "ein_not_exempt" : "status_and_name",
      basis: strong
        ? "a company form, and an EIN the IRS exempt list does not hold"
        : "a company form a charity cannot take",
    });
  }

  const funderRows = [...history.values()].map((entry) => {
    const yearsWithBusiness = [...new Set(entry.business.map((grant) => grant.year))].sort();
    const total = entry.business.reduce((sum, grant) => sum + grant.amount, 0);
    const last = [...entry.business].sort((a, b) => b.year - a.year || b.amount - a.amount)[0];
    return {
      ein: entry.ein,
      name: entry.name,
      city: entry.city,
      kind: entry.kind,
      assets: entry.assets,
      ntee: entry.ntee,
      yearsRead: [...entry.years].sort(),
      grantsSeen: entry.grantsSeen,
      businessGrantCount: entry.business.length,
      confirmedCount: entry.business.filter((grant) => grant.proof === "ein_not_exempt").length,
      possibleCount: entry.business.filter((grant) => grant.proof !== "ein_not_exempt").length,
      businessTotal: total,
      yearsWithBusiness,
      lastGaveYear: last?.year ?? null,
      lastGave: last
        ? { recipient: last.recipient, amount: last.amount, purpose: last.purpose }
        : null,
      business: entry.business.sort((a, b) => b.year - a.year || b.amount - a.amount).slice(0, 12),
      checkedOn: new Date().toISOString().slice(0, 10),
    };
  });

  funderRows.sort(
    (a, b) =>
      b.confirmedCount - a.confirmedCount ||
      (b.lastGaveYear ?? 0) - (a.lastGaveYear ?? 0) ||
      b.businessTotal - a.businessTotal,
  );

  writeFileSync(
    join(STAGING, `history-${STATE.toLowerCase()}.json`),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        state: STATE,
        taxSince: TAX_SINCE,
        indexYears: INDEX_YEARS,
        fundersTargeted: targets.length,
        fundersRead: history.size,
        grantsRead: grants.length,
        unreadFilings,
        rows: funderRows,
      },
      null,
      2,
    )}\n`,
  );

  // The committed summary holds only the funders that paid a business, and
  // only the facts the filing states. The owner still decides what goes live.
  const summaryPath = join(ROOT, "src/data/foundation-business-history.json");
  const existing = existsSync(summaryPath)
    ? JSON.parse(readFileSync(summaryPath, "utf8"))
    : { rows: [] };
  const kept = (existing.rows ?? []).filter((row) => row.state !== STATE);
  const fresh = funderRows
    .filter((row) => row.businessGrantCount > 0)
    .map((row) => ({
      state: STATE,
      ein: row.ein,
      funder: row.name,
      city: row.city,
      kind: row.kind,
      businessGrantCount: row.businessGrantCount,
      confirmedCount: row.confirmedCount,
      possibleCount: row.possibleCount,
      businessTotal: row.businessTotal,
      yearsWithBusiness: row.yearsWithBusiness,
      lastGaveYear: row.lastGaveYear,
      lastGave: row.lastGave,
      business: row.business.slice(0, 5),
    }));
  writeFileSync(
    summaryPath,
    `${JSON.stringify(
      {
        updatedAt: new Date().toISOString().slice(0, 10),
        window: `tax years ${TAX_SINCE} and later`,
        rows: [...kept, ...fresh],
      },
      null,
      2,
    )}\n`,
  );

  for (const row of funderRows.filter((item) => item.businessGrantCount > 0).slice(0, 40)) {
    log(
      [
        String(row.lastGaveYear).padEnd(5),
        `${row.confirmedCount} proof / ${row.possibleCount} possible`.padEnd(24),
        `$${row.businessTotal.toLocaleString()}`.padEnd(12),
        row.name.slice(0, 42),
      ].join(" | "),
    );
  }

  const paidBusiness = funderRows.filter((row) => row.businessGrantCount > 0);
  const toCheck = paidBusiness.slice(0, CHECK);
  for (const row of toCheck) row.status = "needs_open_check";
  log(`\n${paidBusiness.length} funders paid a business; checking ${toCheck.length} pages.`);
  await runPageChecks(toCheck);
  // Write the report again so each page verdict stays with its funder.
  writeFileSync(
    join(STAGING, `history-${STATE.toLowerCase()}.json`),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        state: STATE,
        taxSince: TAX_SINCE,
        indexYears: INDEX_YEARS,
        fundersTargeted: targets.length,
        fundersRead: history.size,
        grantsRead: grants.length,
        unreadFilings,
        rows: funderRows,
      },
      null,
      2,
    )}\n`,
  );

  const ready = toCheck.filter((row) => row.status === "ready_for_owner");
  const candidatePath = CANDS;
  const current = existsSync(candidatePath)
    ? JSON.parse(readFileSync(candidatePath, "utf8"))
    : { rows: [] };
  const remaining = (current.rows ?? []).filter((row) => row.state !== STATE);
  writeFileSync(
    candidatePath,
    `${JSON.stringify(
      {
        updatedAt: new Date().toISOString().slice(0, 10),
        rows: [...remaining, ...ready.map(candidateRow)],
      },
      null,
      2,
    )}\n`,
  );
  log(`\n${ready.length} ready for owner review. Review file: ${candidatePath}`);
  for (const row of ready) {
    log(`  READY: ${row.name} — ${row.openCheck.program ?? "program"} — ${row.openCheck.reason}`);
  }
}

async function main() {
  ensureDir(CACHE);
  ensureDir(STAGING);
  if (HISTORY) return runHistory();
  const targets = await bmfTargets();
  const { year, path } = await indexYear();
  const eins = new Set(targets.map((target) => target.ein));
  const filings = targetFilings(path, eins);
  const listed = knownFunders();

  const all = targets.filter((target) => filings.has(target.ein));
  const byBatch = new Map();
  for (const target of all) {
    for (const filing of filings.get(target.ein)) {
      if (!byBatch.has(filing.batch)) byBatch.set(filing.batch, []);
      if (!byBatch.get(filing.batch).some((entry) => entry.ein === target.ein)) {
        byBatch.get(filing.batch).push({ ...target, filing });
      }
    }
  }
  const batchIds = [...byBatch.keys()].sort();
  // A batch holds filings from every state. Pick the batches that cover the
  // most not-yet-read funders, so a short run reads real rows instead of the
  // alphabetically first batch.
  const remaining = new Set(all.map((target) => target.ein));
  const coverage = batchIds.map((batch) => ({
    batch,
    eins: new Set((byBatch.get(batch) ?? []).map((entry) => entry.ein)),
  }));
  const order = [];
  while (order.length < coverage.length) {
    let best = null;
    let bestGain = -1;
    for (const group of coverage) {
      let gain = 0;
      for (const ein of group.eins) if (remaining.has(ein)) gain += 1;
      if (gain > bestGain) {
        best = group;
        bestGain = gain;
      }
    }
    if (!best) break;
    order.push({ batch: best.batch, gained: bestGain });
    for (const ein of best.eins) remaining.delete(ein);
    coverage.splice(coverage.indexOf(best), 1);
  }
  const chosen = ONLY_BATCH ? [ONLY_BATCH] : order.slice(0, MAX_BATCHES).map((item) => item.batch);

  log(
    `${targets.length} ${STATE} ${KIND} grantmakers at or above $${MIN_ASSETS.toLocaleString()}; ${all.length} with a ${year} filing; ${batchIds.length} filing batches.`,
  );
  log(
    `Best batches by new funders: ${order
      .slice(0, 8)
      .map((item) => `${item.batch} (${item.gained})`)
      .join(", ")}`,
  );
  if (DRY) {
    log(`Dry run: no batch read. The newest filing per funder decides the batch.`);
    return;
  }
  log(`Reading ${chosen.join(", ") || "no batch"} (up to ${PER_BATCH} filings per batch).`);

  const rows = [];
  for (const batch of chosen) {
    const zipPath = join(CACHE, `${batch}.zip`);
    try {
      await download(`${IRS_XML}/${year}/${batch}.zip`, zipPath, 3650);
    } catch (error) {
      log(`  ${batch}: ${error.message}`);
      continue;
    }
    const present = zipEntries(zipPath);
    let read = 0;
    for (const entry of byBatch.get(batch) ?? []) {
      if (read >= PER_BATCH) break;
      // The index can point at a batch that does not hold the XML yet. Read the
      // newest filing that is actually inside this zip, not the newest on paper.
      const filing = filingFor(entry, present, filings);
      if (!filing) {
        rows.push(unread(entry, year, batch, "The filing XML is not in this batch yet."));
        continue;
      }
      const xml = unzipEntry(zipPath, filing.objectId);
      if (!xml) {
        rows.push(unread(entry, year, batch, "The filing XML could not be opened."));
        continue;
      }
      read += 1;
      rows.push(filingRow(entry, filing, xml, year, `${IRS_XML}/${year}/${batch}.zip`, listed));
    }
    log(`  ${batch}: ${read} filings read.`);
    if (CLEAN) spawnSync("rm", ["-f", zipPath]);
  }

  // The index can name a batch that does not hold the XML, and a filing can sit
  // in a bundle this run did not choose. Read the newest filing that is on disk
  // for a target still unread, so a wrong batch name never hides a grantmaker.
  const done = new Set(rows.filter((row) => row.status !== "no_filing_read").map((row) => row.ein));
  const inventory = new Map();
  for (const name of readdirSync(CACHE)) {
    if (!name.startsWith(`${year}_TEOS_XML_`) || !name.endsWith(".zip")) continue;
    const zipPath = join(CACHE, name);
    for (const id of zipEntries(zipPath)) if (!inventory.has(id)) inventory.set(id, zipPath);
  }
  let recovered = 0;
  for (const entry of all) {
    if (recovered >= PER_BATCH) break;
    if (done.has(entry.ein)) continue;
    const filing = (filings.get(entry.ein) ?? []).find((item) => inventory.has(item.objectId));
    if (!filing) continue;
    const xml = unzipEntry(inventory.get(filing.objectId), filing.objectId);
    if (!xml) continue;
    recovered += 1;
    done.add(entry.ein);
    const row = filingRow(
      entry,
      filing,
      xml,
      year,
      `${IRS_XML}/${year}/${filing.batch}.zip`,
      listed,
    );
    const index = rows.findIndex((existing) => existing.ein === entry.ein);
    if (index >= 0) rows[index] = row;
    else rows.push(row);
  }
  log(`  Cached bundles: ${recovered} more funders read from a bundle the index did not name.`);

  // Spend the page-check budget on the funders whose own filing names business
  // giving first, then on public charities whose Schedule I is one total line.
  const toCheck = rows
    .filter((row) => row.status === "needs_open_check")
    .sort((a, b) => b.businessGrantCount - a.businessGrantCount || b.assets - a.assets)
    .slice(0, CHECK);
  await runPageChecks(toCheck);

  rows.sort((a, b) => b.businessGrantCount - a.businessGrantCount || b.assets - a.assets);
  writeFileSync(
    join(STAGING, `${STATE.toLowerCase()}-${KIND}-grantmakers.json`),
    `${JSON.stringify({ generatedAt: new Date().toISOString(), state: STATE, kind: KIND, rows }, null, 2)}\n`,
  );

  const ready = rows.filter((row) => row.status === "ready_for_owner");
  // Only verified, open, for-profit programmes reach the owner's review file.
  const existing = existsSync(CANDS) ? JSON.parse(readFileSync(CANDS, "utf8")) : { rows: [] };
  const kept = (existing.rows ?? []).filter((row) => row.state !== STATE);
  const fresh = ready.map(candidateRow);
  writeFileSync(
    CANDS,
    `${JSON.stringify({ updatedAt: new Date().toISOString().slice(0, 10), rows: [...kept, ...fresh] }, null, 2)}\n`,
  );

  for (const row of rows) {
    log(
      [
        row.status.padEnd(16),
        row.kind.padEnd(7),
        `$${Math.round(row.assets / 1000)}k`,
        `${row.businessGrantCount}/${row.grantCount} business`,
        row.name,
      ].join(" | "),
    );
  }
  log(`\n${rows.length} read, ${ready.length} ready for owner review. Review file: ${CANDS}`);
  for (const row of ready) {
    log(`  READY: ${row.name} — ${row.openCheck.program ?? "program"} — ${row.openCheck.reason}`);
  }
}

/** One staging row from one filing the run could open. */
function filingRow(entry, filing, xml, year, source, listed) {
  const parsed = filing.type === "990PF" ? grantsFromPrivate(xml) : grantsFromPublic(xml);
  const business = parsed.grants.filter(
    (grant) => BUSINESS.test(grant.purpose) && !NOT_A_GRANT.test(grant.purpose),
  );
  const nameKey = normal(entry.name);
  const duplicate = [...listed].some(
    (known) => known && (known === nameKey || (known.length > 8 && nameKey.includes(known))),
  );
  const hasMoney = parsed.total > 0 || parsed.grants.length > 0;
  return {
    ein: entry.ein,
    name: entry.name,
    city: entry.city,
    kind: entry.kind,
    assets: entry.assets,
    ntee: entry.ntee,
    filing: { year, taxPeriod: filing.taxPeriod, type: filing.type, source },
    totalGrants: parsed.total,
    grantCount: parsed.grants.length,
    businessGrantCount: business.length,
    businessGrants: business.sort((a, b) => b.amount - a.amount).slice(0, 5),
    businessSignal: business.length ? "proven" : parsed.itemized ? "none" : "unproven",
    status: duplicate
      ? "already_listed"
      : !hasMoney
        ? "no_grants"
        : business.length || !parsed.itemized
          ? "needs_open_check"
          : "not_business",
    checkedOn: new Date().toISOString().slice(0, 10),
  };
}

function filingFor(entry, present, filings) {
  for (const filing of filings.get(entry.ein) ?? []) {
    if (filing.batch !== entry.filing.batch) continue;
    if (present.has(filing.objectId)) return filing;
  }
  return null;
}

function unread(entry, year, batch, reason) {
  return {
    ein: entry.ein,
    name: entry.name,
    city: entry.city,
    kind: entry.kind,
    assets: entry.assets,
    ntee: entry.ntee,
    filing: {
      year,
      taxPeriod: entry.filing.taxPeriod,
      type: entry.filing.type,
      source: `${IRS_XML}/${year}/${batch}.zip`,
    },
    totalGrants: 0,
    grantCount: 0,
    businessGrantCount: 0,
    businessGrants: [],
    businessSignal: "unknown",
    status: "no_filing_read",
    note: reason,
    checkedOn: new Date().toISOString().slice(0, 10),
  };
}

await main();
