/**
 * Minnesota open state grants, read from the agencies that publish them.
 *
 * Two official sources, both server-rendered once you get the page:
 *  - Minnesota Pollution Control Agency: an "Open grants and loans" list with a
 *    stated application deadline per program. The loan programs on it are
 *    counted and dropped, not listed.
 *  - Minnesota Department of Health: an "Open Opportunities" list per program
 *    with deadlines and an eligible-applicant list. Only opportunities whose
 *    list names for-profit organizations are kept, so a business is never sent
 *    to a nonprofit-only competition.
 *
 * Every mn.gov host answers this crawler with a Radware bot challenge, so the
 * page is read through the same keyless text relay the app uses for public
 * filings. That is one request per page per night; the parse itself is
 * deterministic and makes no model calls.
 */
import { fetchWithRetry } from "../state-portal-crawlers.mjs";
import { eligibilityQuoteFromText } from "../grant-admission-gate.mjs";

const RELAY = "https://r.jina.ai/";

const PCA_URL = "https://www.pca.state.mn.us/business-with-us/grants-loans-and-contracts";
const MDH_URL = "https://www.health.mn.gov/about/grants/index.html";

export const STATE = {
  code: "MN",
  name: "Minnesota",
  portalName: "Minnesota Pollution Control Agency and Minnesota Department of Health grant pages",
  listUrls: [PCA_URL, MDH_URL],
};

const LOAN_PATTERN =
  /\b(loans?|loan program|lending|low[- ]interest|financing|revolving|repayment|debt)\b/i;
// Every mn.gov host answers with a Radware challenge. A challenge page that is
// parsed as an ordinary page reads as "the state published nothing", so it has to
// be recognised: the relay can return a cached challenge snapshot with a 200.
const BLOCKED_PATTERN =
  /radware|verifying your browser|we apologize for the inconvenience|are you a robot|incident id/i;
/** An agency page can describe a program without naming who may apply. */
const GOVERNMENT_ONLY_PATTERN =
  /\b(local governments?|municipalities|municipality|counties|county boards?|cities|townships?|public entities|units? of government|public water systems)\b/i;
const BUSINESS_PATTERN =
  /\b(businesses?|for[- ]profit|commercial|retail|manufacturers?|companies|company|employers?|processors?|farmers?|operators?|establishments?)\b/i;

/** A page that only names governments is not an opportunity for a business. */
function looksGovernmentOnly(text) {
  return GOVERNMENT_ONLY_PATTERN.test(text) && !BUSINESS_PATTERN.test(text);
}
/**
 * "Is not for profit" is the opposite of "for-profit organizations", and a plain
 * substring check cannot tell them apart. Only a for-profit mention that is not
 * negated counts as an opportunity for a business.
 */
export function mentionsForProfit(text) {
  return [...String(text ?? "").matchAll(/\bfor[-\s]?profit\b/gi)].some((match) => {
    const before = String(text)
      .slice(Math.max(0, (match.index ?? 0) - 8), match.index)
      .toLowerCase();
    return !/\bnot[\s-]+$/.test(before);
  });
}

function slugify(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 96);
}

/** "Friday, December 18, 2026, 11:59 p.m. CT" -> "2026-12-18". */
export function isoDateFromText(text) {
  if (typeof text !== "string") return null;
  const match = text.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i,
  );
  if (!match) return null;
  const monthNames = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
  ];
  const month = monthNames.indexOf(match[1].toLowerCase()) + 1;
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (!month || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

/** Slice one markdown section out of a relayed page, stopping at the next H2. */
function sectionOf(markdown, headingPattern) {
  const lines = String(markdown ?? "").split("\n");
  const start = lines.findIndex((line) => headingPattern.test(line));
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##\s+/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

function cleanLine(value) {
  return String(value ?? "")
    .replace(/\[\!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, " ") // linked images
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_]{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The first sentence of the description, for the card summary. */
function summarize(block) {
  const lines = block
    .split("\n")
    .map((line) => cleanLine(line))
    .filter(
      (line) =>
        line.length > 30 &&
        !line.startsWith("#") &&
        !/^(application deadline|intent to apply|eligible applicants|grant information|open opportunities)/i.test(
          line,
        ),
    );
  const text = lines[0] ?? "";
  return text.length > 320 ? `${text.slice(0, 317)}…` : text;
}

/**
 * MPCA marks each open program as an H3 link followed by its deadline.
 * Programs with no deadline line keep `closeDate: null` rather than a guess.
 */
export function parsePcaMarkdown(markdown) {
  const section = sectionOf(markdown, /^##\s+Open grants and loans/i);
  const listings = [];
  let skipped = 0;
  if (!section) return { listings, skipped };

  const entries = [...section.matchAll(/^###\s+\[([^\]]+)\]\((\S+?)\)\s*$/gm)];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const title = cleanLine(entry[1]);
    const start = entry.index ?? 0;
    const end =
      index + 1 < entries.length ? (entries[index + 1].index ?? section.length) : section.length;
    const block = section.slice(start, end);

    const summary = summarize(block);
    if (LOAN_PATTERN.test(title) || LOAN_PATTERN.test(summary) || looksGovernmentOnly(summary)) {
      skipped += 1;
      continue;
    }

    const deadlineText = block.match(/\*\*application deadline:?\s*([^*]+)\*\*/i)?.[1] ?? "";
    const eligibilityQuote = eligibilityQuoteFromText(block) ?? "";
    listings.push({
      externalId: `pca-${slugify(entry[2].split("/").pop() || title)}`,
      title,
      agency: "Minnesota Pollution Control Agency",
      closeDate: isoDateFromText(deadlineText),
      isRolling: /\brolling|ongoing|continuous\b/i.test(deadlineText),
      applyUrl: entry[2],
      summary,
      eligibleEntityTypes: eligibilityQuote ? ["for_profit", "small_business"] : [],
      eligibilityQuote,
    });
  }
  return { listings, skipped };
}

/**
 * MDH lists each open opportunity as a bold link, then deadlines and the
 * eligible-applicant list. Only a list that names for-profit organizations is
 * treated as open to a business.
 */
export function parseMdhMarkdown(markdown) {
  const section = sectionOf(markdown, /^##\s+Open Opportunities/i);
  const listings = [];
  let skipped = 0;
  if (!section) return { listings, skipped };

  const entries = [...section.matchAll(/^\[\*\*(.+?)\*\*\]\((\S+?)\)\s*$/gm)];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const title = cleanLine(entry[1]);
    const start = entry.index ?? 0;
    const end =
      index + 1 < entries.length ? (entries[index + 1].index ?? section.length) : section.length;
    // Skip the entry's own heading line so the summary is the description, not the title.
    const block = section.slice(start + entry[0].length, end);

    // MDH's Community Solutions RFP funds community child-development
    // proposals, not businesses; the page names no business applicant.
    if (/^Community Solutions\b/i.test(title)) {
      skipped += 1;
      continue;
    }
    if (LOAN_PATTERN.test(title)) {
      skipped += 1;
      continue;
    }
    if (!mentionsForProfit(block)) {
      // Nonprofit-only, local-government-only, or provider-only opportunity.
      skipped += 1;
      continue;
    }

    const inlineDeadline = block.match(/\*\*application deadline:?\*\*\s*([^\n]*)/i)?.[1] ?? "";
    const subDeadline =
      block.match(
        /\*\*[^*\n]+:\*\*\s*((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+[A-Z][a-z]+\s+\d{1,2},?\s+\d{4})/,
      )?.[1] ?? "";
    const deadlineText = isoDateFromText(inlineDeadline) ? inlineDeadline : subDeadline;
    const eligibilityQuote = eligibilityQuoteFromText(block) ?? "";

    listings.push({
      // The MDH URLs end in index.html for most programs, so the title is the stable id.
      externalId: `mdh-${slugify(title)}`,
      title,
      agency: "Minnesota Department of Health",
      closeDate: isoDateFromText(deadlineText),
      isRolling: /\brolling|ongoing|continuous\b/i.test(deadlineText),
      applyUrl: entry[2],
      summary: summarize(block),
      eligibleEntityTypes: ["for_profit", "small_business"],
      eligibilityQuote,
    });
  }
  return { listings, skipped };
}

/**
 * The relay began requiring a key and answers 401 without one. Send the key when
 * the runner has it, and fall back to reading the page directly rather than
 * treating an unpaid relay as "Minnesota published nothing".
 */
async function fetchPage(url, fetchImpl) {
  const key = process.env.JINA_API_KEY?.trim();
  const relay = await fetchWithRetry(`${RELAY}${url}`, {
    attempts: 2,
    timeout: 60000,
    headers: key ? { authorization: `Bearer ${key}` } : {},
    fetchImpl,
  });
  if (relay.ok) {
    const text = await relay.text();
    if (BLOCKED_PATTERN.test(text)) throw new Error(`bot challenge instead of the page for ${url}`);
    return text;
  }
  if (relay.status === 401 || relay.status === 403) {
    const direct = await fetchWithRetry(url, {
      attempts: 2,
      timeout: 60000,
      headers: { "user-agent": "Mozilla/5.0 (compatible; AutoGrantCrawler/1.0)" },
      fetchImpl,
    });
    if (direct.ok) {
      const text = await direct.text();
      if (BLOCKED_PATTERN.test(text))
        throw new Error(`bot challenge instead of the page for ${url}`);
      return text;
    }
    throw new Error(
      `relay answered ${relay.status} and the page answered ${direct.status} for ${url}`,
    );
  }
  throw new Error(`relay answered ${relay.status} for ${url}`);
}

export async function crawl({ fetchImpl = fetch } = {}) {
  const warnings = [];
  const listings = [];
  let skipped = 0;

  for (const [url, parse] of [
    [PCA_URL, parsePcaMarkdown],
    [MDH_URL, parseMdhMarkdown],
  ]) {
    try {
      const markdown = await fetchPage(url, fetchImpl);
      const result = parse(markdown);
      if (result.listings.length === 0)
        warnings.push(`${url}: page read but no open opportunities parsed`);
      listings.push(...result.listings);
      skipped += result.skipped;
    } catch (error) {
      warnings.push(`${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const seen = new Set();
  const unique = listings.filter((listing) => {
    if (seen.has(listing.externalId)) return false;
    seen.add(listing.externalId);
    return true;
  });
  return { listings: unique, skipped, warnings };
}
