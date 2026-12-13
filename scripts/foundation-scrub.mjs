#!/usr/bin/env bun
/**
 * Foundation scrub: IRS 990 data to checked grant candidates.
 *
 * Step 1 reads the IRS Business Master File for one state and keeps private
 * foundations. Step 2 joins the e-file index to their 990-PF filings, so the
 * list is "who files", not "who gives". Step 3 opens the filing and reads the
 * itemized grants, so a foundation earns a place only when it has given money
 * for something a business can use. Step 4 searches the funder's own page,
 * checks that the programme is open now, and checks who may apply.
 *
 * Nothing is added to the product here. A candidate is written to a staging
 * file, and the owner reviews it. The main grant feed never reads this file.
 *
 * Usage:
 *   bun scripts/foundation-scrub.mjs --state IA --limit 12 --check 3
 *   bun scripts/foundation-scrub.mjs --state IA --limit 40 --check 0
 *
 * The raw IRS files live in data/irs/ and are not committed. A daily run
 * reuses the cache and deletes the big zip files after use.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const CACHE = join(ROOT, "data/irs");
const STAGING = join(CACHE, "staging");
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
const CHECK = Number(args.get("check") ?? 0);
const MIN_ASSETS = Number(args.get("min-assets") ?? 1_000_000);
const MAX_BATCHES = Number(args.get("max-batches") ?? 2);
const PER_BATCH = Number(args.get("per-batch") ?? 4);
const ONLY_BATCH = args.get("batch") ?? "";
const CLEAN = args.get("clean") === "true";

const BUSINESS =
  /small business|business|entrepreneur|startup|start-up|economic development|workforce|job creation|microenterprise|commerce|industry|manufactur|retail|hospitality|farm|agricultur/iu;
const NOT_A_GRANT =
  /scholarship|tuition|student aid|conference|seminar|research grant to a university/iu;
// Aggregator and social pages do not count as the funder's own page.
const SOCIAL =
  /irs\.gov|propublica|candid|guidestar|causeiq|instrumentl|grantwatch|grantstation|grantable|charitynavigator|foundationcenter|grantnav|990|opencorporates|facebook|linkedin|twitter|x\.com|youtube|instagram|tiktok/iu;
const GENERIC_NAME_WORDS = new Set([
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
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`Download failed ${response.status}: ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  writeFileSync(path, buffer);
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

async function bmfFoundations() {
  const path = join(CACHE, `eo_${STATE.toLowerCase()}.csv`);
  await download(`${IRS_SOI}/eo_${STATE.toLowerCase()}.csv`, path);
  const rows = csvObjects(readFileSync(path, "utf8"));
  const found = [];
  for (const row of rows) {
    const subsection = row.SUBSECTION?.padStart(2, "0");
    const code = row.FOUNDATION?.padStart(2, "0");
    // 03 non-operating, 04 4947(a)(1) trust. 02 operating foundations seldom give.
    if (subsection !== "03" || (code !== "03" && code !== "04")) continue;
    const assets = Number(row.ASSET_AMT || 0);
    if (!(assets >= MIN_ASSETS)) continue;
    found.push({
      ein: row.EIN.trim(),
      name: row.NAME.trim(),
      city: row.CITY.trim(),
      assets,
      ruling: row.RULING,
      foundationCode: code,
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

function filingsByEin(path, eins) {
  const byEin = new Map();
  const rows = parseCsv(readFileSync(path, "utf8"));
  rows.shift();
  for (const row of rows) {
    const [returnId, , ein, taxPeriod, , name, type, , objectId, batch] = row;
    if (type !== "990PF" || !eins.has(ein)) continue;
    const current = byEin.get(ein);
    if (!current || taxPeriod > current.taxPeriod) {
      byEin.set(ein, { returnId, ein, taxPeriod, name, objectId, batch });
    }
  }
  return byEin;
}

function unzipEntry(zipPath, batch, objectId) {
  // Some bundles keep the XML at the root and some in a folder named after the batch.
  for (const entry of [`${objectId}_public.xml`, `${batch}/${objectId}_public.xml`]) {
    const result = spawnSync("unzip", ["-p", zipPath, entry], {
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8",
    });
    if (result.status === 0 && result.stdout) return result.stdout;
  }
  return "";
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

function grantsFrom(xml) {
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
    grants.push({ recipient, amount, purpose });
  }
  return { total, grants };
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
    snippet: String(result.description ?? ""),
  }));
}

async function readPage(url) {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 AutoGrant research" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain/iu.test(type)) return null;
    const html = await response.text();
    const text = plainPage(html).slice(0, 24_000);
    if (text.length < 400) return null;
    const title = textOf(html, "title").slice(0, 160);
    return { url, title, text };
  } catch {
    return null;
  }
}

async function checkOpen(funder) {
  const pages = await braveSearch(`"${funder.name}" grant application ${STATE} 2026`);
  // Only the funder's own site can confirm an open programme.
  const tokens = funder.name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/gu, " ")
    .split(/\s+/u)
    .filter((word) => word.length >= 5 && !GENERIC_NAME_WORDS.has(word));
  const own = (page) => tokens.some((token) => hostOf(page.url).includes(token));
  const candidates = pages
    .filter((page) => /^https?:\/\//u.test(page.url) && !SOCIAL.test(page.url) && own(page))
    .slice(0, 3);
  for (const candidate of candidates) {
    const page = await readPage(candidate.url);
    if (page) return { ...page, snippet: candidate.snippet };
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
    "Return one JSON object only, no markdown.",
    "Use only the page text. If a fact is not there, use null. Never guess an amount or a date.",
    'Shape: {"open":"open|closed|unknown","who":"for_profit|nonprofit|both|individual|unknown","awardMin":number|null,"awardMax":number|null,"deadline":"YYYY-MM-DD"|null,"rolling":true|false,"program":"short name"|null,"applyUrl":"https://..."|null,"quote":"one sentence copied from the page","reason":"one short sentence"}',
    "open means the page says applications are being accepted now, or gives a future deadline. A page with no date and no application form is unknown.",
    "who means who the page says may apply. for_profit means a business, company or LLC may apply.",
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
  const verdict = {
    open: ["open", "closed", "unknown"].includes(parsed.open) ? parsed.open : "unknown",
    who: ["for_profit", "nonprofit", "both", "individual", "unknown"].includes(parsed.who)
      ? parsed.who
      : "unknown",
    awardMin: Number.isFinite(Number(parsed.awardMin)) ? Number(parsed.awardMin) : null,
    awardMax: Number.isFinite(Number(parsed.awardMax)) ? Number(parsed.awardMax) : null,
    deadline: /^\d{4}-\d{2}-\d{2}$/u.test(String(parsed.deadline ?? "")) ? parsed.deadline : null,
    rolling: parsed.rolling === true,
    program: typeof parsed.program === "string" ? parsed.program.slice(0, 120) : null,
    applyUrl: typeof parsed.applyUrl === "string" ? parsed.applyUrl : null,
    reason: String(parsed.reason ?? "").slice(0, 240),
    quote,
    quoteVerified: quoteInPage(quote, page.text),
    sourceUrl: page.url,
  };
  const applyOnPage =
    verdict.applyUrl && /^https?:\/\//u.test(verdict.applyUrl)
      ? page.text.includes(verdict.applyUrl) || hostOf(verdict.applyUrl) === hostOf(page.url)
      : false;
  verdict.ready =
    verdict.open === "open" &&
    (verdict.who === "for_profit" || verdict.who === "both") &&
    verdict.quoteVerified &&
    Number(verdict.awardMax) > 0 &&
    (verdict.deadline !== null || verdict.rolling === true) &&
    applyOnPage;
  return verdict;
}

async function main() {
  ensureDir(CACHE);
  ensureDir(STAGING);
  const foundations = await bmfFoundations();
  const { year, path } = await indexYear();
  const eins = new Set(foundations.map((funder) => funder.ein));
  const filings = filingsByEin(path, eins);
  const listed = knownFunders();

  const all = foundations
    .filter((funder) => filings.has(funder.ein))
    .sort((a, b) => b.assets - a.assets);

  // One filing batch is a 100 MB zip, so a run reads a few batches, not all.
  const byBatch = new Map();
  for (const funder of all) {
    const batch = filings.get(funder.ein).batch;
    if (!byBatch.has(batch)) byBatch.set(batch, []);
    byBatch.get(batch).push(funder);
  }
  const batchIds = [...byBatch.keys()].sort();
  const chosen = (ONLY_BATCH ? [ONLY_BATCH] : batchIds.slice(0, MAX_BATCHES)).filter(Boolean);
  // A funder earns a look by what it gave, not by its size, so read the batch
  // first and rank after. `--per-batch` caps the reads, not the output.
  const candidates = chosen.flatMap((batch) => (byBatch.get(batch) ?? []).slice(0, PER_BATCH));

  log(
    `${foundations.length} ${STATE} private foundations at or above $${MIN_ASSETS.toLocaleString()}; ${filings.size} have a ${year} 990-PF; ${byBatch.size} filing batches.`,
  );
  log(`Reading ${candidates.length} funders from ${chosen.join(", ") || "no batch"}.`);

  const ownedBatches = new Set(candidates.map((funder) => filings.get(funder.ein).batch));
  log(`Filing batches needed: ${[...ownedBatches].join(", ") || "none"}`);

  const rows = [];
  for (const funder of candidates) {
    const filing = filings.get(funder.ein);
    let xml = "";
    const zipPath = join(CACHE, `${filing.batch}.zip`);
    if (!existsSync(zipPath)) {
      log(`Downloading ${filing.batch}.zip (about 100 MB, kept only for this run).`);
      try {
        await download(`${IRS_XML}/${year}/${filing.batch}.zip`, zipPath, 3650);
      } catch (error) {
        log(`  ${funder.name}: ${error.message}`);
        continue;
      }
    }
    xml = unzipEntry(zipPath, filing.batch, filing.objectId);
    if (!xml) {
      rows.push({
        ein: funder.ein,
        name: funder.name,
        city: funder.city,
        assets: funder.assets,
        filing: {
          year,
          taxPeriod: filing.taxPeriod,
          source: `${IRS_XML}/${year}/${filing.batch}.zip`,
        },
        totalGrants: 0,
        grantCount: 0,
        businessGrantCount: 0,
        businessGrants: [],
        status: "no_filing_read",
        checkedOn: new Date().toISOString().slice(0, 10),
      });
      continue;
    }
    const { total, grants } = grantsFrom(xml);
    const business = grants
      .filter((grant) => BUSINESS.test(grant.purpose) && !NOT_A_GRANT.test(grant.purpose))
      .sort((a, b) => b.amount - a.amount);

    const nameKey = normal(funder.name);
    const duplicate = [...listed].some(
      (known) => known && (known === nameKey || (known.length > 8 && nameKey.includes(known))),
    );

    const row = {
      ein: funder.ein,
      name: funder.name,
      city: funder.city,
      assets: funder.assets,
      filing: {
        year,
        taxPeriod: filing.taxPeriod,
        source: `${IRS_XML}/${year}/${filing.batch}.zip`,
      },
      totalGrants: total,
      grantCount: grants.length,
      businessGrantCount: business.length,
      businessGrants: business.slice(0, 5),
      status: duplicate ? "already_listed" : business.length ? "needs_open_check" : "not_business",
      checkedOn: new Date().toISOString().slice(0, 10),
    };
    rows.push(row);
  }
  if (CLEAN) {
    for (const batch of ownedBatches) {
      const zipPath = join(CACHE, `${batch}.zip`);
      if (existsSync(zipPath)) spawnSync("rm", ["-f", zipPath]);
    }
  }

  rows.sort((a, b) => b.businessGrantCount - a.businessGrantCount || b.assets - a.assets);
  const toCheck = rows.filter((row) => row.status === "needs_open_check").slice(0, CHECK);
  for (const [index, row] of toCheck.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, 1_100));
    log(`Checking ${row.name} ...`);
    try {
      const page = await checkOpen(row);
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
  }

  const output = {
    generatedAt: new Date().toISOString(),
    state: STATE,
    sources: [
      "IRS Exempt Organizations Business Master File",
      `IRS Form 990-PF e-file index ${year}`,
    ],
    minAssets: MIN_ASSETS,
    rows,
  };
  const outPath = join(STAGING, `${STATE.toLowerCase()}-foundations.json`);
  writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);

  for (const row of rows) {
    log(
      [
        row.status.padEnd(17),
        `$${Math.round(row.assets / 1000)}k assets`,
        `${row.businessGrantCount}/${row.grantCount} grants fit a business`,
        row.name,
      ].join(" | "),
    );
  }
  const ready = rows.filter((row) => row.status === "ready_for_owner");
  log(`\n${rows.length} read, ${ready.length} ready for owner review. Staging: ${outPath}`);
  for (const row of ready) {
    log(`  READY: ${row.name} — ${row.openCheck.program ?? "program"} — ${row.openCheck.reason}`);
  }
}

await main();
