/**
 * South Carolina state grant parser.
 *
 * South Carolina has no single storefront like IowaGrants.gov. What it does
 * publish, server-rendered and machine-readable, is a small set of program
 * indexes: SC Commerce's grants index, the Department of Agriculture's grants
 * page, and the SC ACRE program page. This module reads those indexes, follows
 * each program's own page, and keeps only programs a for-profit business or
 * producer can actually use.
 *
 * Rules that keep the feed honest:
 * - A deadline is emitted only when the state's own page states a date.
 * - An award amount is emitted only when the page states one unambiguous figure.
 * - Public-entity-only programs are skipped on purpose, with the reason in the
 *   warnings, because a small business cannot apply to them.
 * - Loans, guarantees and royalty/equity arrangements are skipped through the
 *   shared repayable policy, never a local copy of that rule.
 */

import { fetchWithRetry, htmlToLines, sleep } from "../state-portal-crawlers.mjs";
import { eligibilityQuoteFromText } from "../grant-admission-gate.mjs";
import { isRepayableGrant } from "../../supabase/functions/_shared/repayable-policy.mjs";

export const STATE = {
  code: "SC",
  name: "South Carolina",
  portalName: "SC Department of Commerce, SC Department of Agriculture and SC ACRE",
  listUrls: [
    "https://www.sccommerce.com/incentives-grants/grants",
    "https://agriculture.sc.gov/farm-and-business-support/grants/",
    "https://acre-sc.com/programs/",
  ],
};

const COMMERCE_INDEX = STATE.listUrls[0];
const AGRICULTURE_INDEX = STATE.listUrls[1];
const ACRE_PROGRAMS = STATE.listUrls[2];

/**
 * Programs whose own pages say the applicant must be a county, municipality,
 * state agency, university or nonprofit. Reading them again every night would
 * only add rows a business has to filter out by hand.
 */
const PUBLIC_ENTITY_ONLY = [
  "community-development-block-grant",
  "appalachian-regional-commission-arc",
  "rural-development-initiative-rdi",
  "southeast-crescent-regional-commission-scrc",
  "specialty-crop-block-grant",
  "specialty-crop-multi-state-program",
];

/**
 * Pages that sit in a grants index but do not fund a business: these are food
 * distribution and nutrition programs (vouchers for seniors, food bank
 * commodities), not grants an applicant can win.
 */
const NOT_A_GRANT = ["sfmnp", "tefap-csfp"];

/** A closed program whose last cycle is long past is reference, not a lead. */
const STALE_CLOSED_DAYS = 540;

/** Index links that are navigation or paperwork, not a program page. */
const NOT_A_PROGRAM =
  /(how-apply|program-documents|forms-library|connect-grants-expert|thank-you|contacts|resources|training|planning-reporting|amendments)/i;

const LOCALE_PREFIX = /^\/(de|es|fr|it|ja|ko|pt|zh|vi)\//i;

const MONTH_ORDER = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

/** "Sept.", "September" and "SEP" all mean the ninth month. */
function monthNumber(token) {
  const key = token.toLowerCase().replace(/\./g, "").slice(0, 3);
  const index = MONTH_ORDER.indexOf(key);
  return index >= 0 ? index + 1 : null;
}

/** One stable id per program, without a doubled state prefix. */
function idFor(slug) {
  return `sc-${slug.replace(/^sc-/, "")}`;
}

function isStaleClosed(closeDate) {
  if (!closeDate) return false;
  const closed = Date.parse(`${closeDate}T00:00:00Z`);
  if (!Number.isFinite(closed)) return false;
  return Date.now() - closed > STALE_CLOSED_DAYS * 24 * 60 * 60 * 1000;
}

function slugOf(url) {
  const path = new URL(url).pathname.replace(/\/+$/, "");
  const last = path.split("/").filter(Boolean).pop() ?? "";
  return last
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function absolute(href, base) {
  try {
    const url = new URL(href, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/+$/, "") || url.toString();
  } catch {
    return null;
  }
}

/** Every anchor on an index page, already absolute and de-duplicated. */
export function extractLinks(html, baseUrl) {
  const links = [];
  const seen = new Set();
  for (const match of String(html ?? "").matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = absolute(match[1], baseUrl);
    if (!url || seen.has(url)) continue;
    const text = match[2]
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/\s+/g, " ")
      .trim();
    seen.add(url);
    links.push({ url, text });
  }
  return links;
}

/** Agriculture's site navigation, which must not be mistaken for a program. */
const AG_NAV = new Set([
  "market-bulletin",
  "market-news",
  "inside-scda",
  "find-local",
  "about",
  "farm-and-business-support",
  "permits-and-inspections",
  "news",
  "contact",
  "divisions",
  "grants",
]);

/**
 * The program pages a business could be eligible for, in page order.
 *
 * SC Commerce nests every program under `/incentives-grants/grants/<slug>`.
 * The Department of Agriculture instead puts each program at the site root
 * (`/helene/`, `/specialty-crop-block-grant/`), so that index needs its own
 * rule: one path segment, and not one of the site's navigation pages.
 */
export function programLinks(html, indexUrl, mode = "commerce") {
  const index = new URL(indexUrl);
  return extractLinks(html, indexUrl)
    .filter(({ url, text }) => {
      const parsed = new URL(url);
      if (parsed.host !== index.host) return false;
      if (LOCALE_PREFIX.test(parsed.pathname)) return false;
      if (NOT_A_PROGRAM.test(parsed.pathname)) return false;
      if (text.length < 3) return false;
      if (mode === "agriculture") {
        const segments = parsed.pathname.split("/").filter(Boolean);
        if (segments.length !== 1) return false;
        return !AG_NAV.has(segments[0].toLowerCase());
      }
      return /\/grants\/[a-z0-9-]+$/i.test(parsed.pathname);
    })
    .map(({ url }) => url);
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Parse a date the page actually wrote: "October 16, 2026", "Oct. 30, 2026" or
 * "09/30/2026". A day without a year is not a deadline we can stand behind, so
 * it returns null rather than borrowing the current year.
 */
export function parseStatedDate(text) {
  if (typeof text !== "string") return null;
  const long = text.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i,
  );
  if (long) {
    const month = monthNumber(long[1]);
    if (!month) return null;
    const day = Number(long[2]);
    const year = Number(long[3]);
    if (day < 1 || day > 31) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const numeric = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (numeric) {
    const [, month, day, year] = numeric;
    if (Number(month) < 1 || Number(month) > 12) return null;
    if (Number(day) < 1 || Number(day) > 31) return null;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  return null;
}

/** The first date the page ties to a deadline, and the sentence it came from. */
export function findDeadline(lines) {
  // Stay on one line but allow periods inside it: "accepted … from Sept. 1
  // through Sept. 30" is one sentence, and a period-breaking pattern missed it.
  const marker =
    /(deadline|due by|due on|closing date|application period|applications?\b[^\n]{0,60}\b(?:open|close[sd]?|due|accepted|accepting)\b|accept(?:ed|ing)\b[^\n]{0,80}\b(?:through|until)\b)/i;
  for (let i = 0; i < lines.length; i += 1) {
    if (!marker.test(lines[i])) continue;
    const window = [lines[i], lines[i + 1] ?? "", lines[i + 2] ?? ""].join(" ");
    const date = parseStatedDate(window);
    if (date) return { date, sentence: lines[i] };
  }
  return null;
}

export function isRolling(lines) {
  return lines.some((line) =>
    /\b(rolling(?:\s+basis)?|year[- ]round|ongoing basis|continuous(?:\s+basis)?|accepted at any time|accepted and reviewed as we receive them|as we receive them|open until funds? (?:are )?(?:exhausted|run out|depleted)|until funds? (?:are )?(?:exhausted|run out|depleted)|first[- ]come,?\s+first[- ]serv(?:ed|e)|while (?:program )?funding (?:remains|is) available|while funds? (?:last|remain|are available)|applications? (?:are )?(?:accepted|reviewed|processed) (?:on a )?first[- ]come|open cycle|now accepting applications)\b/i.test(
      line,
    ),
  );
}

function moneyValue(raw) {
  const cleaned = raw.replace(/,/g, "");
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/**
 * One award figure only. A page that lists two tracks ($50,000 and $75,000) or
 * prior awards keeps its numbers in the summary instead of becoming a single
 * misleading "up to" amount.
 */
export function parseAward(lines) {
  const text = lines.join(" ");
  const upTo = [...text.matchAll(/\bup to \$([\d,]+(?:\.\d+)?)\s*(million|thousand|k)?\b/gi)]
    .map((m) => {
      const base = moneyValue(m[1]);
      if (base === null) return null;
      const unit = (m[2] ?? "").toLowerCase();
      if (unit === "million") return base * 1_000_000;
      if (unit === "thousand" || unit === "k") return base * 1_000;
      return base;
    })
    .filter((value) => value !== null);
  const distinct = [...new Set(upTo)];
  if (distinct.length === 1) return { floor: 0, ceiling: distinct[0] };
  return null;
}

/** Open, closed, or unknown, using only what the page says (plus its own date). */
export function statusOf(lines, closeDate) {
  const text = lines.join(" ");
  if (
    /\b(no longer accepting|applications? (?:are|is)\s+(?:currently\s+|now\s+)?closed|application period[^.]{0,40}closed|closed on|next (?:application )?cycle (?:opens|will open) soon|not (?:currently )?accepting applications)\b/i.test(
      text,
    )
  ) {
    return "closed";
  }
  if (closeDate && closeDate < todayIso()) return "closed";
  if (isRolling(lines)) return "open";
  if (
    /\b(applications? (?:are|is) (?:now )?(?:open|being accepted)|applications? (?:are |will be )?accepted|accepting applications|apply now)\b/i.test(
      text,
    )
  ) {
    return "open";
  }
  return "unknown";
}

const PAGE_NOISE =
  /^(skip to main|welcome to south carolina|search|menu|home|about|contact|news|events|site map|translate|share|print|back to top|download|click here)/i;

/** The first real sentence of the program description. */
export function firstParagraph(lines) {
  return (
    lines.find(
      (line) =>
        line.length >= 60 &&
        !PAGE_NOISE.test(line) &&
        !/cookie|javascript|browser|newsletter|subscribe/i.test(line) &&
        !/^(copyright|©)/i.test(line),
    ) ?? ""
  );
}

/** Does this page describe something a for-profit business can apply for? */
export function businessEligible(lines) {
  const text = lines.join(" ").toLowerCase();
  const publicOnly =
    /(county and municipal governments|units? of local government|eligible applicants (?:include|are)[^.]{0,120}(municipal|county government|state agenc))|institutions? of higher (?:education|learning) only|nonprofits? only/i.test(
      text,
    );
  if (publicOnly) return false;
  return /(small business|for[- ]profit|business track|companies|company|entrepreneur|producer|processor|farmer|farm\b|business)/i.test(
    text,
  );
}

function titleOf(html, lines) {
  const head = String(html ?? "").match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const fromTitle = head ? head.replace(/\s+/g, " ").split("|")[0].trim() : "";
  if (fromTitle && !/page not found|just a moment/i.test(fromTitle)) return fromTitle;
  return lines.find((line) => line.length > 4 && line.length < 140 && !PAGE_NOISE.test(line)) ?? "";
}

function listingFromPage({ html, url, agency }) {
  const lines = htmlToLines(html);
  const title = titleOf(html, lines);
  if (!title || /page not found/i.test(title)) {
    return { skip: "empty-page" };
  }
  const slug = slugOf(url);
  if (PUBLIC_ENTITY_ONLY.some((known) => slug.includes(known))) {
    return { skip: "public-entity-only" };
  }
  if (NOT_A_GRANT.includes(slug)) {
    return { skip: "not-a-grant" };
  }
  if (!businessEligible(lines)) {
    return { skip: "no-business-eligibility" };
  }
  const deadline = findDeadline(lines);
  const award = parseAward(lines);
  const closeDate = deadline?.date ?? null;
  if (isStaleClosed(closeDate)) {
    return { skip: "stale-closed-cycle" };
  }
  const summary = firstParagraph(lines);
  const eligibilityQuote = eligibilityQuoteFromText(lines.join(" ")) ?? "";
  return {
    listing: {
      externalId: idFor(slug),
      title,
      agency,
      closeDate,
      isRolling: isRolling(lines),
      applyUrl: url,
      ...(award ? { awardFloor: award.floor, awardCeiling: award.ceiling } : {}),
      ...(summary ? { summary } : {}),
      status: statusOf(lines, closeDate),
      deadlineNote: deadline?.sentence ?? null,
      eligibleEntityTypes: eligibilityQuote ? ["for_profit", "small_business"] : [],
      eligibilityQuote,
    },
  };
}

/**
 * ACRE runs its own program site with two business-facing programs on one page.
 * They are read as separate listings because they have separate audiences.
 */
export function parseAcrePrograms(html) {
  const lines = htmlToLines(html);
  const listings = [];
  // A section starts at a short heading line followed by real prose, which
  // skips the same words in the site navigation.
  const starts = (pattern) => {
    const found = [];
    for (let index = 0; index < lines.length; index += 1) {
      // The <title> and the first heading can arrive on one line, so allow a
      // little more than a bare heading, but never a sentence that merely
      // mentions the program.
      if (!pattern.test(lines[index]) || lines[index].length > 120) continue;
      if (/[.!?]$/.test(lines[index].trim())) continue;
      if (lines.slice(index + 1, index + 7).some((line) => line.length > 40)) found.push(index);
    }
    return found;
  };
  const advancedStarts = starts(/advanced entrepreneurship program/i);
  const planningStarts = starts(/planning curriculum|agribusiness planning/i);
  const seedStarts = starts(/seeds for success/i);
  const advanced = advancedStarts[0] ?? -1;
  // The planning curriculum is a course, not a grant, so it is not a listing.
  const headings = [...advancedStarts, ...planningStarts, ...seedStarts].sort((a, b) => a - b);
  // Each program's text ends at the next program heading, whichever order the
  // site uses. Without this, the next program's "up to $X" makes this one look
  // ambiguous and the award disappears.
  const endOf = (start) => headings.find((index) => index > start) ?? start + 40;
  const advance = (fromIndex, pattern) => {
    if (fromIndex < 0) return "";
    const slice = lines.slice(fromIndex, fromIndex + 120);
    return slice.find((line) => pattern.test(line) && line.length > 50) ?? "";
  };

  if (advanced >= 0) {
    const award = parseAward(lines.slice(advanced, endOf(advanced)));
    const advancedQuote = eligibilityQuoteFromText(lines.slice(advanced, endOf(advanced)).join(" ")) ?? "";
    listings.push({
      externalId: "sc-acre-advanced-entrepreneurship",
      title: "SC ACRE Advanced Entrepreneurship Program",
      agency: "SC ACRE (South Carolina Department of Agriculture)",
      closeDate: null,
      isRolling: false,
      applyUrl: ACRE_PROGRAMS,
      ...(award ? { awardFloor: award.floor, awardCeiling: award.ceiling } : {}),
      summary:
        advance(advanced, /designed for|flagship|pitch/) || "ACRE's flagship agribusiness program.",
      status: "unknown",
      deadlineNote: null,
      eligibleEntityTypes: advancedQuote ? ["for_profit", "small_business"] : [],
      eligibilityQuote: advancedQuote,
    });
  }
  return listings;
}

/**
 * Read the three SC indexes, then each program page. Nothing is invented: a page
 * that does not state a deadline yields no deadline, and a page that is not for
 * businesses yields no listing.
 */
export async function crawl({ fetchImpl = fetch, maxPages = 14, pauseMs = 250 } = {}) {
  const warnings = [];
  const listings = [];
  const skippedReasons = [];
  const droppedIds = ["sc-acre-agribusiness-planning"];
  let skipped = 0;

  const fetchText = async (url) => {
    const response = await fetchWithRetry(url, { fetchImpl, attempts: 2, timeout: 25000 });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return await response.text();
  };

  const pages = [
    { index: COMMERCE_INDEX, agency: "SC Department of Commerce", mode: "commerce" },
    { index: AGRICULTURE_INDEX, agency: "SC Department of Agriculture", mode: "agriculture" },
  ];

  for (const { index, agency, mode } of pages) {
    let targets = [];
    try {
      targets = programLinks(await fetchText(index), index, mode);
    } catch (error) {
      warnings.push(
        `${index} could not be read: ${error instanceof Error ? error.message : "unknown"}`,
      );
      continue;
    }
    for (const url of targets.slice(0, maxPages)) {
      try {
        const result = listingFromPage({ html: await fetchText(url), url, agency });
        if (result.skip) {
          skipped += 1;
          skippedReasons.push(`${slugOf(url)}:${result.skip}`);
          continue;
        }
        const listing = result.listing;
        if (isRepayableGrant({ id: listing.externalId, title: listing.title })) {
          skipped += 1;
          skippedReasons.push(`${slugOf(url)}:repayable`);
          continue;
        }
        listings.push(listing);
      } catch (error) {
        warnings.push(
          `${url} could not be read: ${error instanceof Error ? error.message : "unknown"}`,
        );
      } finally {
        await sleep(pauseMs);
      }
    }
  }

  try {
    for (const listing of parseAcrePrograms(await fetchText(ACRE_PROGRAMS))) {
      if (isRepayableGrant({ id: listing.externalId, title: listing.title })) {
        skipped += 1;
        skippedReasons.push(`${listing.externalId}:repayable`);
        continue;
      }
      listings.push(listing);
    }
  } catch (error) {
    warnings.push(
      `${ACRE_PROGRAMS} could not be read: ${error instanceof Error ? error.message : "unknown"}`,
    );
  }

  if (skippedReasons.length) {
    warnings.push(`skipped ${skippedReasonSummary(skippedReasons)}`);
  }

  return { listings, skipped, warnings, droppedIds, seen: listings.length + skipped };
}

function skippedReasonSummary(reasons) {
  const counts = new Map();
  for (const reason of reasons) {
    const key = reason.split(":").pop() ?? reason;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].map(([reason, count]) => `${count} (${reason})`).join(", ");
}
