/**
 * One junk-listing rule for the app, the crawlers and the nightly cleanup.
 *
 * Privacy, sign-in, help and article pages are not grant programs. They slip
 * into the catalog because they contain words such as "grant" and "apply".
 * Keeping the patterns here stops the feed filter and the crawl filter from
 * drifting apart.
 */

export const LISTING_QUALITY_URL_KEYS = [
  "portalUrl",
  "portal_url",
  "officialApplicationUrl",
  "official_application_url",
  "sourceUrl",
  "url",
  "directApplyUrl",
  "direct_apply_url",
];

/**
 * Path segments for legal, account and help pages. Article paths are separate:
 * a real grant can live under a funder's /news/ or /articles/ section, so only
 * discovery rows (rebuilt from source) are dropped for an article path.
 */
const JUNK_PATH =
  /(?:^|\/)(?:privacy(?:[-_ ]?(?:policy|notice|statement))?|terms(?:[-_ ]?(?:of[-_ ]?(?:use|service|conditions)|and[-_ ]?conditions))?|cookies?(?:[-_ ]?(?:policy|notice))?|sign[-_ ]?(?:in|up)|log[-_ ]?(?:in|on|out)|login|signup|create[-_ ]?account|register|forgot[-_ ]?password|reset[-_ ]?password|help(?:[-_ ]?center)?|faq)(?:\.(?:html?|php|aspx?|jsp))?(?:\/|$)/iu;

/** Path segments that usually hold articles rather than a program page. */
const ARTICLE_PATH =
  /(?:^|\/)(?:blog|news|news[-_]?detail[_a-z0-9-]*(?:\.(?:php|html?|aspx?))?|articles?|stories|insights|learn|guides?)(?:\/|$)/iu;

/** Words that mark a title as a legal, account or help page. */
const JUNK_TITLE =
  /\b(?:privacy\s+(?:policy|notice|statement)|terms\s+(?:of\s+(?:use|service)|and\s+conditions)|cookie\s+(?:policy|notice)|(?:sign|log)[\s-]?(?:in|up|on|out)|login|signup|create\s+an?\s+account|forgot(?:ten)?\s+password|reset\s+password)\b/iu;

/** A navigation link saved as a program title, such as "Apply for a Grant → Funder". */
const NAV_TITLE = /(?:→|➡|⇒|➔|➜|›|»)/u;

/** A title that is only a navigation page name, such as "Home - Funder". */
const PAGE_TITLE =
  /^\s*(?:home|about(?:\s+us)?|contact(?:\s+us)?|help(?:\s+center)?|faq|support|search|sitemap|privacy|terms|login|log\s*in|sign\s*in|sign\s*up|register|funding\s+opportunities|certifications?|website\s+feedback|how\s+to\s+apply|get\s+pre[- ]?approved(?:\s+now)?|(?:small\s+business\s+)?application\s+form|start\s+(?:your\s+)?application|apply\s+now)\s*(?:[|–—-].*)?$/iu;

/**
 * Titles that describe an article or roundup about grants, not a program.
 * A bare "Application Form" title is caught by PAGE_TITLE; "Application Form"
 * is not rejected inside a longer title because a real program page can call
 * itself "... Grant ... Application Form".
 */
const LISTICLE_TITLE =
  /^\s*(?:the\s+)?(?!19\d{2}\b|20\d{2}\b)\d{1,3}\s+(?:[A-Za-z0-9&'’-]+\s+){0,5}(?:options|grants|programs|ways|places|funders|resources|tips)\b|\btop\s+(?:\d{1,3}\s+)?(?:[A-Za-z0-9&'’-]+\s+){0,3}(?:grants?|programs?|funders?)\b|\bthe\s+best\s+grants\b|\bgrants?\s+for\b[^.]{0,60}\b(?:options|programs|guide)\b|what'?s still running|\bguide\s+to\b|\bhow\s+to\s+(?:find|get|apply|claim)\b|\bfunding\s+guide\b|\b20\d\d\b[^.]{0,20}\bguide\b|\bhow\s+do\s+i\s+get\b|\bfree\s+money\b|\bfree\s+grant\s+tips\b|\ball\s+grants\b|^\s*home\s*[|–—-]|\bgrants?\s+(?:in|for)\b[^.]{0,30}\b(?:state|city|county|programs?|new\s+york|ohio|texas|florida|california)\b|\bfree\s+grant\s+funding\b|\bgovernment\s+grant\s+opportunities\b|\bapply\s+for\s+these\b[^.]{0,80}\bgrants?\b|\bneed\s+funding\s+for\s+your\b|\bapplication\s+guide\b|\bfunding\s+opportunities\b/iu;

/** Certification guides are informational, not grant money. */
const CERTIFICATION_GUIDE =
  /^\s*(?:sba|small\s+business\s+administration)\s+(?:certifications?|hubzone|8\(a\)|wosb|vosb|business\s+development)\b|\bhubzone\s+program\b|\b(?:8\(a\)|wosb|vosb)\s+(?:program|certification)\b/iu;

function firstUrl(input) {
  if (!input || typeof input !== "object") return "";
  for (const key of LISTING_QUALITY_URL_KEYS) {
    const value = input[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/** Sources that hold past awards or old tax records, not open applications. */
const HISTORICAL_SPEND_SOURCES = new Set([
  "usaspending_discovery",
  "propublica_foundations",
  "irs_990",
  "irs_990pf",
]);

/**
 * True when a row is a closed award record or an IRS 990 foundation record.
 * Those rows stay in the database for research, but never in the action feed.
 */
export function isHistoricalSpendListing(input) {
  if (!input || typeof input !== "object") return false;
  const source = String(input.source_system ?? input.sourceSystem ?? "")
    .trim()
    .toLowerCase();
  if (HISTORICAL_SPEND_SOURCES.has(source)) return true;
  const title = String(input.title ?? "").trim();
  const summary = String(input.summary ?? input.summary_text ?? input.summaryText ?? "");
  return /\baward record$/iu.test(title) || /Public USAspending award record:/iu.test(summary);
}

/** True when a title is a privacy page, article, roundup or certification guide. */
export function isJunkListingTitle(title) {
  const text = String(title ?? "").trim();
  if (!text) return false;
  if (JUNK_TITLE.test(text) || PAGE_TITLE.test(text)) return true;
  if (NAV_TITLE.test(text)) return true;
  if (LISTICLE_TITLE.test(text)) return true;
  if (CERTIFICATION_GUIDE.test(text)) return true;
  return false;
}

/** True when a stored funder name is really a footer or policy label. */
export function isJunkListingFunder(funder) {
  const text = String(funder ?? "").trim();
  if (!text) return false;
  return JUNK_TITLE.test(text) || PAGE_TITLE.test(text);
}

/** True when a URL points at a privacy, sign-in, help or article page. */
export function isJunkListingUrl(url) {
  const value = String(url ?? "").trim();
  if (!value) return false;
  let path = value;
  try {
    path = new URL(value).pathname;
  } catch {
    // A stored path without a host still gets the same segment check.
  }
  return JUNK_PATH.test(path);
}

/** Read-time junk check for one listing. It reads the page title and URLs only. */
export function isJunkGrantListing(input) {
  if (!input || typeof input !== "object") return false;
  if (isJunkListingTitle(input.title)) return true;
  if (isJunkListingFunder(input.funder_name ?? input.funderName ?? input.funder)) return true;
  if (isJunkListingUrl(firstUrl(input))) return true;
  return false;
}

/** True for a URL under an article section such as /blog/ or /news/. */
export function isArticlePath(url) {
  const value = String(url ?? "").trim();
  if (!value) return false;
  let path = value;
  try {
    path = new URL(value).pathname;
  } catch {
    // A stored path without a host still gets the same segment check.
  }
  return ARTICLE_PATH.test(path);
}

/** Crawl-time junk check for one page, its title and its funder label. */
export function isJunkProgramPage(url, title = "", funder = "") {
  if (isJunkListingTitle(title)) return true;
  if (isJunkListingFunder(funder)) return true;
  return isJunkListingUrl(url);
}
