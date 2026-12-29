/**
 * Generic crawler for a state economic-development program index.
 *
 * Most states publish no feed and no unified portal, but several publish one
 * server-rendered index that links to each program's own page. This reads that
 * index, keeps only links that are plainly a program on the same official host,
 * then reads each program page with the Tennessee parser so a deadline and an
 * award cap are reported only when the page states them.
 *
 * Deliberately conservative: a tax credit, loan, report, news item, event or
 * lookup tool is skipped, and nothing is inferred from a link alone. A program
 * page that states no date still becomes a row (status "check current cycle"),
 * because a business can prepare against it, but it never gets an invented
 * deadline.
 */
import { fetchWithRetry, htmlToLines, sleep } from "../state-portal-crawlers.mjs";
import { isNonDilutiveText, isRepayableGrant } from "../../supabase/functions/_shared/repayable-policy.mjs";
import { eligibilityExcludesBusiness, eligibilitySectionText } from "../grant-admission-gate.mjs";
import { firstParagraph } from "./sc.mjs";
import { parseProgramPage } from "./tn.mjs";

const GRANT_WORD = /\b(grants?|fund|funding|awards?|incentives?|assistance|rebates?|programs?)\b/i;
/** Things that sit in a program index without being a grant a business can win. */
const EXCLUDE_TITLE =
  /\b(reports?|lookup|news|events?|webinars?|calendar|training|credits?|loans?|tax(?:es)?|boards?|commissions?|staff|contact)\b/i;
const EXCLUDE_PATH = /\/(reports?|news|events?|calendar|lookup|login|contact|about|staff|board)\b/i;
const PROGRAM_PATH = /\/(grants?|programs?|fund|funding|incentives?|assistance|awards?)\b/i;
const SECTION_LABEL =
  /^(?:programs?|grants?|funding(?:\s+opportunities)?|incentives?|assistance|awards?)$/i;
/** A page that only names governments is not an opportunity for a business. */
const GOVERNMENT_ONLY =
  /\b(local governments?|municipalities|counties|county boards?|cities|townships?|public entities|units? of government|public water systems|state agencies|school districts?)\b/i;
const BUSINESS_WORD =
  /\b(business(?:es)?|for[-\s]?profit|companies|company|employers?|farms?|farmers?|producers?|manufacturers?|entrepreneurs?)\b/i;
/** Loan and equity pages that slip past the title guard. */
const LOAN_PAGE_SIGNAL =
  /\b(?:loan[- ]loss reserve|loan application|loan guarantee|loan program|lending program|loans? to (?:small )?business(?:es)?|micro-?lending|low-interest loans?|equity investment)\b/i;

function cleanTitle(value) {
  return htmlToLines(value)
    .join(" ")
    .replace(/&#(\d{2,5});/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]{2,5});/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Placeholder segments a CMS puts on every page. Oregon's program pages all end
 * in `/Pages/default.aspx`, so keeping them made every program share one id and
 * the whole state's upsert fail on the duplicate key.
 */
const GENERIC_SEGMENT = /^(?:pages?|index|default|home)$/i;

function slugFromUrl(url) {
  try {
    const { pathname } = new URL(url);
    return (
      pathname
        .toLowerCase()
        .replace(/\.(?:aspx|html?|php)$/u, "")
        .split("/")
        .filter((segment) => segment && !GENERIC_SEGMENT.test(segment))
        .slice(-2)
        .join("-")
        .replace(/[^a-z0-9-]+/gu, "-")
        .replace(/^-|-$/gu, "")
        .slice(0, 72) || "program"
    );
  } catch {
    return "program";
  }
}

/** Program links on one index page, same host only, each path once. */
export function extractProgramLinks(html, baseUrl) {
  const base = new URL(baseUrl);
  const baseHost = base.hostname.replace(/^www\./u, "");
  const seen = new Set();
  const links = [];
  for (const match of String(html ?? "").matchAll(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/giu,
  )) {
    const href = match[1];
    if (!href || href.startsWith("#") || /^(?:mailto|tel|javascript):/iu.test(href)) continue;
    let url;
    try {
      url = new URL(href, base);
    } catch {
      continue;
    }
    if (!/^https?:$/u.test(url.protocol)) continue;
    if (url.hostname.replace(/^www\./u, "") !== baseHost) continue;
    if (!PROGRAM_PATH.test(url.pathname) || EXCLUDE_PATH.test(url.pathname)) continue;
    const title = cleanTitle(match[2]);
    if (title.length < 8 || title.length > 90) continue;
    if (!GRANT_WORD.test(title) || EXCLUDE_TITLE.test(title)) continue;
    if (SECTION_LABEL.test(title)) continue;
    const key = url.pathname.replace(/\/$/u, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ title, url: url.href });
  }
  return links;
}

/**
 * Read one state's index and its program pages.
 *
 * `maxPrograms` keeps the nightly job inside its timeout; a state index with
 * hundreds of entries still contributes its first twenty programs, and the cap
 * is logged so a growing index is visible rather than silently truncated.
 */
export async function crawlState(
  state,
  { fetchImpl = fetch, maxPrograms = 20, pauseMs = 120 } = {},
) {
  const warnings = [];
  const listings = [];
  const droppedIds = [];
  let skipped = 0;

  const index = await fetchWithRetry(state.listUrl, {
    attempts: 3,
    timeout: 30_000,
    fetchImpl,
  });
  if (!index.ok) throw new Error(`${state.portalName} index returned HTTP ${index.status}`);
  const links = extractProgramLinks(await index.text(), state.listUrl);
  if (links.length === 0) {
    throw new Error(`${state.portalName} index contained no program links.`);
  }
  if (links.length > maxPrograms) {
    warnings.push(`${links.length} program links on the index; reading the first ${maxPrograms}.`);
  }

  for (const link of links.slice(0, maxPrograms)) {
    const externalId = `${state.code.toLowerCase()}-prog-${slugFromUrl(link.url)}`;
    if (state.excludeTitle instanceof RegExp && state.excludeTitle.test(link.title)) {
      // A section heading on the index, not a program.
      skipped += 1;
      continue;
    }
    if (isRepayableGrant({ id: link.url, title: link.title, summaryText: "" })) {
      skipped += 1;
      droppedIds.push(externalId);
      continue;
    }
    let page = {};
    try {
      const response = await fetchWithRetry(link.url, {
        attempts: 2,
        timeout: 25_000,
        fetchImpl,
      });
      if (response.ok) {
        const html = await response.text();
        const lines = htmlToLines(html);
        const pageText = lines.join("\n");
        // A county block grant or a water-system loan sits in the same index.
        const text = lines.join(" ");
        if (GOVERNMENT_ONLY.test(text) && !BUSINESS_WORD.test(text)) {
          skipped += 1;
          droppedIds.push(externalId);
          continue;
        }
        // The eligibility block names only nonprofits, governments, schools or
        // artists: no for-profit business can use this money.
        if (eligibilityExcludesBusiness(pageText)) {
          skipped += 1;
          droppedIds.push(externalId);
          continue;
        }
        // A loan, equity or bond program is not non-dilutive grant money. The
        // policy handles negated mentions ("funds may not repay debt"), so the
        // full page text is checked, not only its first line.
        if (
          LOAN_PAGE_SIGNAL.test(pageText) ||
          !isNonDilutiveText(pageText.slice(0, 16000)) ||
          !isNonDilutiveText(`${firstParagraph(lines)} ${eligibilitySectionText(pageText)}`)
        ) {
          skipped += 1;
          droppedIds.push(externalId);
          continue;
        }
        page = parseProgramPage(html, link.url);
      } else {
        warnings.push(`${link.title}: program page returned HTTP ${response.status}`);
      }
    } catch (error) {
      warnings.push(`${link.title}: ${error instanceof Error ? error.message : String(error)}`);
    }

    const summary = String(page.summary ?? "").trim();
    if (isRepayableGrant({ id: link.url, title: link.title, summaryText: summary })) {
      skipped += 1;
      droppedIds.push(externalId);
      continue;
    }

    listings.push({
      externalId,
      title: link.title,
      agency: state.portalName,
      closeDate: page.isClosed ? null : (page.closeDate ?? null),
      isRolling: page.isClosed ? false : Boolean(page.isRolling),
      isClosed: Boolean(page.isClosed),
      applyUrl: link.url,
      awardFloor: page.awardCeiling === undefined ? undefined : 0,
      awardCeiling: page.awardCeiling,
      ...(summary ? { summary } : {}),
      eligibleEntityTypes: Array.isArray(page.eligibleEntityTypes) ? page.eligibleEntityTypes : [],
      eligibilityQuote: page.eligibilityQuote ?? "",
    });
    if (pauseMs > 0) await sleep(pauseMs);
  }

  return { listings, skipped, warnings, droppedIds, seen: Math.min(links.length, maxPrograms) };
}
