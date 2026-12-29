/**
 * Tennessee state grant crawl.
 *
 * Tennessee publishes no single machine-readable list of business grants. The
 * one official index that is both server-rendered and deadline-bearing is the
 * Tennessee Arts Commission's grant opportunities page: a card grid of programs,
 * each linking to a program page that states its own deadline and award cap.
 * TNECD's "Grants" pages describe programs but publish no opportunity list, and
 * the rural funding directory is a client-side Coveo search app with no HTML to
 * read, so neither is crawled here.
 *
 * Everything is read from the official pages, nothing is guessed: a deadline is
 * reported only when the page states one date, and an award only when the page
 * states a cap.
 */
import { fetchWithRetry, htmlToLines, sleep } from "../state-portal-crawlers.mjs";
import {
  eligibilityQuoteFromText,
  quoteSupportsBusiness,
} from "../grant-admission-gate.mjs";

export const STATE = {
  code: "TN",
  name: "Tennessee",
  portalName: "Tennessee Arts Commission",
  listUrls: ["https://tnartscommission.org/grants/"],
};

const LOAN_PATTERN =
  /\b(?:loans?|loan\s+fund|revolving|guaranty|guarantee|line\s+of\s+credit|credit\s+facility|bond|equity|royalt(?:y|ies)|revenue[- ]based|forgivable)\b/i;

const ROLLING_PATTERN =
  /\b(?:rolling(?:\s+basis)?|ongoing\s+basis|year[- ]round|continuous\s+basis|accepted\s+(?:at\s+any\s+time|anytime|throughout\s+the\s+year|on\s+a\s+rolling\s+basis|and\s+reviewed\s+as\s+we\s+receive\s+them)|applications?\s+(?:are\s+)?(?:accepted|reviewed)\s+on\s+a\s+rolling\s+basis|first[- ]come,?\s+first[- ]serv(?:ed|e)|while\s+(?:program\s+)?funding\s+(?:remains|is)\s+available|while\s+funds?\s+(?:last|remain|are\s+available)|until\s+funds?\s+(?:are\s+)?(?:exhausted|run\s+out|depleted)|open\s+cycle|now\s+accepting\s+applications)\b/i;

const MONTHS = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function decode(value) {
  return (
    String(value ?? "")
      // Numeric entities appear in the card titles ("&#038;" for "&"); without
      // this the feed would show the raw entity to the applicant.
      .replace(/&#(\d{2,5});/g, (_, code) => String.fromCharCode(Number(code)))
      .replace(/&#x([0-9a-f]{2,5});/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
      .replace(/&#8217;|&#039;/g, "'")
      .replace(/&#8211;|&#8212;/g, "-")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#36;/g, "$")
  );
}

function textOf(html) {
  return decode(String(html ?? "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function isoDate(monthName, day, year) {
  const month = MONTHS[String(monthName).toLowerCase()];
  const dayNumber = Number(day);
  const yearNumber = Number(year);
  if (!month || !Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) return null;
  if (!Number.isInteger(yearNumber) || yearNumber < 2000 || yearNumber > 2100) return null;
  // "February 30" is not a date: the round-trip rejects day 31 in a 30-day
  // month and February 29 in a non-leap year.
  const date = new Date(Date.UTC(yearNumber, month - 1, dayNumber));
  if (
    date.getUTCFullYear() !== yearNumber ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== dayNumber
  ) {
    return null;
  }
  const paddedMonth = String(month).padStart(2, "0");
  const paddedDay = String(dayNumber).padStart(2, "0");
  return `${yearNumber}-${paddedMonth}-${paddedDay}`;
}

const DATE_PATTERN =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi;
const NUMERIC_DATE_PATTERN = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g;

function isoNumericDate(month, day, year) {
  const monthNumber = Number(month);
  const dayNumber = Number(day);
  const yearNumber = Number(year);
  if (monthNumber < 1 || monthNumber > 12 || dayNumber < 1 || dayNumber > 31) return null;
  if (!Number.isInteger(yearNumber) || yearNumber < 2000 || yearNumber > 2100) return null;
  const date = new Date(Date.UTC(yearNumber, monthNumber - 1, dayNumber));
  if (
    date.getUTCFullYear() !== yearNumber ||
    date.getUTCMonth() !== monthNumber - 1 ||
    date.getUTCDate() !== dayNumber
  ) {
    return null;
  }
  return `${yearNumber}-${String(monthNumber).padStart(2, "0")}-${String(dayNumber).padStart(2, "0")}`;
}

/** Every dated shape the page prints (month-name or M/D/YYYY), with its offset. */
function dateMatches(text) {
  const source = String(text ?? "");
  const found = [];
  for (const match of source.matchAll(DATE_PATTERN)) {
    const iso = isoDate(match[1], match[2], match[3]);
    if (iso) found.push({ iso, index: match.index ?? 0 });
  }
  for (const match of source.matchAll(NUMERIC_DATE_PATTERN)) {
    const iso = isoNumericDate(match[1], match[2], match[3]);
    if (iso) found.push({ iso, index: match.index ?? 0 });
  }
  return found.sort((left, right) => left.index - right.index);
}

/**
 * Choose the closing date from a deadline paragraph.
 *
 * A paragraph often names two dates: when the portal opens and when the
 * application is due. The due date is the one introduced by "by", "due",
 * "closes" or "no later than"; a date with no such lead-in is not treated as
 * the deadline, and when the paragraph is ambiguous the result stays null.
 */
export function pickDeadlineDate(text) {
  const source = String(text ?? "");
  // Only words that introduce a due date count here. The "Deadline" heading
  // applies to the whole paragraph, so treating it as a marker would make the
  // opening date look like a deadline too.
  const marker = /\b(?:by|due|closes?|no\s+later\s+than|before)\b/gi;
  const markers = [...source.matchAll(marker)].map((match) => match.index ?? 0);

  const candidates = [];
  for (const match of dateMatches(source)) {
    const iso = match.iso;
    const at = match.index;
    const before = markers.filter((index) => index < at);
    const distance = before.length ? at - before[before.length - 1] : Number.POSITIVE_INFINITY;
    candidates.push({ iso, distance });
  }

  const near = candidates.filter((candidate) => candidate.distance <= 80);
  if (near.length === 1) return near[0].iso;
  if (near.length > 1) {
    const [first, second] = [...near].sort((a, b) => a.distance - b.distance);
    // Two due dates this close together mean the wording is ambiguous.
    return second - first >= 0 && second.distance - first.distance > 25 ? first.iso : null;
  }

  const all = findDates(source);
  return all.length === 1 ? all[0] : null;
}

/** Every date on the page, in order, as ISO strings. */
export function findDates(text) {
  return dateMatches(text).map((match) => match.iso);
}

/** "Arts Build Communities" -> "arts-build-communities-grant" from its URL. */
function slugFromUrl(url) {
  try {
    const { pathname } = new URL(url);
    const parts = pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1] ?? "";
    if (last && last !== "grants") return last;
    return parts.filter((part) => part !== "grants").join("-") || "grant";
  } catch {
    return "";
  }
}

/**
 * Read the card grid: `<div class="card"> <h3><a href=…>Title</a></h3> <p>Summary</p>`.
 * Program links outside the grid (navigation, archive links) are ignored.
 */
export function parseGrantsIndex(html) {
  const source = String(html ?? "");
  const cards = [];
  for (const block of source.split(/<div class="card">/i).slice(1)) {
    const link = block.match(/<h3[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const summaryMatch = block.match(/<p>([\s\S]{0,500}?)<\/p>/i);
    const title = textOf(link[2]);
    const url = decode(link[1]).trim();
    if (!title || !/^https?:\/\//i.test(url)) continue;
    if (!/tnartscommission\.org/i.test(url)) continue;
    cards.push({ title, url, summary: summaryMatch ? textOf(summaryMatch[1]) : "" });
  }

  // The same program can appear twice on the page; keep the first occurrence.
  const seen = new Set();
  return cards.filter((card) => {
    const key = slugFromUrl(card.url) || card.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Read one program page. A deadline is returned only when the page states a
 * single unambiguous date; two dates in the deadline paragraph (an opening date
 * and a closing date, for example) leave it null rather than guessing which is
 * the deadline.
 */
export function parseProgramPage(html, url = "") {
  const lines = htmlToLines(html);
  const text = lines.join("\n");

  const deadlineIndex = lines.findIndex((line) =>
    /^(?:application\s+)?deadline\b|^deadline\s+(?:and|&)\s+how\s+to\s+apply\b/i.test(line),
  );
  let closeDate = null;
  let deadlinePhrase = "";
  if (deadlineIndex >= 0) {
    const window = lines
      .slice(deadlineIndex, deadlineIndex + 12)
      .join(" ")
      .slice(0, 500);
    deadlinePhrase = window;
    closeDate = pickDeadlineDate(window);
  }
  if (!closeDate) {
    // A labelled date elsewhere on the page ("Application Deadline: Dec 18,
    // 2026", "Close Date: 6/30/2027", "Application Period Closes: December 27, 2024").
    const labelled = [
      ...text.matchAll(
        /(?:(?:application|submission|proposal|grant)\s+)?(?:period\s+)?(?:deadline|close[sd]?\s+date|closes)\s*(?::|-|–|is|on)?\s*([^\n]{0,120})/gi,
      ),
    ].flatMap((match) => findDates(match[1]));
    if (labelled.length === 1) closeDate = labelled[0];
  }

  const isRolling = ROLLING_PATTERN.test(text) && !closeDate;

  const awardMatch = text.match(
    /(?:up\s+to|maximum(?:\s+grant)?(?:\s+amount)?(?:\s+of)?|no\s+more\s+than)\s*\$([0-9][0-9,]*)\s*(million|billion|thousand|m\b|k\b)?/i,
  );
  const awardCeiling = awardMatch
    ? Number(awardMatch[1].replace(/,/g, "")) *
      ({
        million: 1_000_000,
        m: 1_000_000,
        billion: 1_000_000_000,
        thousand: 1_000,
        k: 1_000,
      }[String(awardMatch[2] ?? "").toLowerCase()] ?? 1)
    : undefined;

  const mentionsNonprofit = /501\s*\(\s*c\s*\)\s*\(\s*3\s*\)|501c3|nonprofit/i.test(text);
  const mentionsIndividual = /\bindividual\s+artists?\b/i.test(text);
  const isClosed =
    /\b(?:program|applications?|cycle)\s+(?:is\s+|are\s+)?(?:currently\s+|now\s+)?(?:closed|not\s+being\s+accepted)\b/i.test(
      text,
    ) ||
    /\bno\s+longer\s+accepting(?:\s+applications)?\b/i.test(text) ||
    /\bnot\s+(?:currently\s+)?accepting\s+applications\b/i.test(text) ||
    /\bnext\s+(?:application\s+)?cycle\s+(?:opens|will\s+open)\s+soon\b/i.test(text);
  const mentionsBusiness = /\bfor[- ]profit\b|\bbusiness(?:es)?\b/i.test(text);
  const eligibleEntityTypes = [];
  if (mentionsBusiness) eligibleEntityTypes.push("for_profit");
  if (mentionsNonprofit) eligibleEntityTypes.push("nonprofit_501c3");
  if (mentionsIndividual) eligibleEntityTypes.push("individual");

  const eligibilityLine =
    lines.find((line) => /^(who\s+may\s+apply|eligible\s+applicants?|eligibility)\b/i.test(line)) ??
    "";
  const eligibilityQuote = eligibilityQuoteFromText(text) ?? "";
  const summaryParts = [
    deadlinePhrase ? `Deadline wording on the program page: ${deadlinePhrase}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    closeDate,
    isRolling,
    awardCeiling: Number.isFinite(awardCeiling) ? awardCeiling : undefined,
    eligibleEntityTypes,
    isClosed,
    eligibilityLine,
    eligibilityQuote,
    summary: summaryParts.slice(0, 400),
    url,
    pageText: text,
  };
}

function isLoanProgram(title, summary) {
  return LOAN_PATTERN.test(`${title} ${summary}`);
}

/**
 * Crawl the Tennessee Arts Commission index and each program page.
 *
 * `maxPrograms` keeps the nightly run polite and inside the job timeout; the
 * index currently lists fewer than 30 programs.
 */
export async function crawl({ fetchImpl = fetch, maxPrograms = 30, pauseMs = 150 } = {}) {
  const warnings = [];
  const droppedIds = [];
  let skipped = 0;
  const listings = [];

  const indexUrl = STATE.listUrls[0];
  const indexResponse = await fetchWithRetry(indexUrl, { attempts: 3, timeout: 30000, fetchImpl });
  if (!indexResponse.ok) {
    throw new Error(`${STATE.portalName} index returned HTTP ${indexResponse.status}`);
  }
  const cards = parseGrantsIndex(await indexResponse.text());
  if (cards.length === 0) {
    throw new Error(`${STATE.portalName} index contained no program cards.`);
  }

  for (const card of cards.slice(0, maxPrograms)) {
    if (isLoanProgram(card.title, card.summary)) {
      skipped += 1;
      continue;
    }
    let page = {
      closeDate: null,
      isRolling: false,
      isClosed: false,
      eligibleEntityTypes: [],
      eligibilityLine: "",
      eligibilityQuote: "",
      summary: "",
    };
    try {
      const response = await fetchWithRetry(card.url, { attempts: 2, timeout: 25000, fetchImpl });
      if (response.ok) page = parseProgramPage(await response.text(), card.url);
      else warnings.push(`${card.title}: program page returned HTTP ${response.status}`);
    } catch (error) {
      warnings.push(`${card.title}: ${error instanceof Error ? error.message : String(error)}`);
    }

    const parts = [
      card.summary,
      page.eligibilityLine ? `Who may apply: ${page.eligibilityLine}` : "",
    ].filter(Boolean);
    if (isLoanProgram(card.title, parts.join(" "))) {
      skipped += 1;
      continue;
    }

    listCard({
      card,
      page,
      parts,
      listings,
      droppedIds,
    });
    if (pauseMs > 0) await sleep(pauseMs);
  }

  return { listings, skipped, warnings, droppedIds, seen: cards.length };
}

function listCard({ card, page, parts, listings, droppedIds }) {
  const externalId = `arts-${slugFromUrl(card.url)}`;
  // Tennessee Arts Commission money goes to nonprofits, schools, governments and
  // individual artists. A card whose page names only those applicants is not a
  // business grant; recording its id lets the hold file drop an old entry.
  // Every program on this index is an arts commission program; the page must
  // quote a sentence that shows a for-profit business may apply, or it is not a
  // business grant. The quote also excludes pages whose eligibility block names
  // only nonprofits, schools, governments or individual artists.
  const businessQuote = Boolean(page.eligibilityQuote && quoteSupportsBusiness(page.eligibilityQuote));
  if (!businessQuote) {
    droppedIds.push(externalId);
    return;
  }
  listings.push({
    externalId,
    title: card.title,
    agency: STATE.portalName,
    closeDate: page.isClosed ? null : page.closeDate,
    isRolling: page.isClosed ? false : page.isRolling,
    isClosed: page.isClosed,
    applyUrl: card.url,
    awardFloor: page.awardCeiling === undefined ? undefined : 0,
    awardCeiling: page.awardCeiling,
    summary: parts.join(" ").slice(0, 500),
    eligibleEntityTypes: page.eligibleEntityTypes,
    eligibilityQuote: page.eligibilityQuote ?? "",
  });
}
