/**
 * Owner portal site scan helpers.
 *
 * The verified owner saves one portal login. AutoGrant signs in with that
 * login in the remote browser, follows grant links on that same site, reads
 * the visible pages and returns only page snapshots. This module turns those
 * pages into shared `site_grants` rows that pass the same feed gates as every
 * other listing: open now, non-dilutive, draftable, free to enter and open to
 * a for-profit business. Nothing is guessed: facts come from the page, and a
 * page that does not show an amount, a business eligibility sentence or an
 * open window is skipped with a plain reason.
 *
 * The browser script never solves a CAPTCHA or one-time code, never follows a
 * link off the saved login site, never stores cookies or returns a password,
 * clears marketing opt-in boxes before sign-in and never follows subscribe,
 * newsletter or account settings pages. It reads the page title and headings
 * first to skip account pages, and it pauses between page loads.
 */

import { extractAdministrativeRequirementsReport } from "@/lib/grants/admin-requirements";
import { isDraftableGrant } from "@/lib/grants/draftable";
import { costShareObligation, step2ListingFromGrant } from "@/lib/grants/step2-verdict";
import { isActionableGrant, isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import {
  isJunkListingFunder,
  isJunkListingTitle,
  isJunkListingUrl,
} from "@/lib/grants/listing-quality";
import {
  pageSnapshotFieldQuestions,
  pageSnapshotQuestions,
  type SnapshotField,
} from "@/lib/grants/page-snapshot";
import {
  portalHost,
  portalHttpsUrl,
  portalSiteMatches,
  type PortalLoginSecret,
} from "@/lib/grants/portal-browser";
import { PORTAL_SIGNIN_EVALUATE_SOURCE } from "@/lib/grants/portal-signin-script";
import {
  parsePortalScanStopReason,
  PORTAL_SCAN_QUEUE_ITEM_LIMIT,
  PORTAL_SCAN_STOP_MESSAGES,
  PORTAL_SCAN_VISITED_URL_LIMIT,
  sanitizePortalScanResume,
  type PortalSiteScanQueueItem,
  type PortalSiteScanResume,
  type PortalSiteScanStopReason,
} from "@/lib/grants/portal-scan-coverage";
import {
  extractSectionRequirements,
  type SectionCriterion,
  type SectionPrompt,
} from "@/lib/grants/section-requirements";
import { mapSiteGrantToUnified, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";
import { removedGrantIds } from "@/lib/grants/merge-sources";
import {
  DEFAULT_STAGE_TAGS,
  extractHardEligibilityLimits,
  hardLimitLabels,
  hasHardLimits,
} from "@/lib/grants/hard-limits";
import { extractAwardOdds } from "@/lib/grants/award-odds";
import {
  deadlineInstantPassed,
  deadlineLocalDate,
  deadlineTimeText,
  hasDeadlineDetail,
  resolveDeadlineDetail,
  storableDeadlineDetail,
  type DeadlineCadence,
  type DeadlineDetail,
} from "@/lib/grants/deadline-detail";
import {
  funderIdentityText,
  resolveFunderIdentity,
  storableFunderIdentity,
  type SponsorType,
} from "@/lib/grants/funder-identity";

export const PORTAL_SITE_SCAN_SOURCE_SYSTEM = "owner_portal_scan";
export const PORTAL_SITE_SCAN_TIMEOUT_MS = 115_000;
export const PORTAL_SITE_SCAN_REQUEST_TIMEOUT_MS = 125_000;
export const PORTAL_SITE_SCAN_MAX_PAGES = 60;
export const PORTAL_SITE_SCAN_MAX_TEXT = 28_000;
export const PORTAL_SITE_SCAN_MAX_FIELDS = 160;
export const PORTAL_SITE_SCAN_MAX_LINKS = 200;
export const PORTAL_SITE_SCAN_TIME_BUDGET_MS = 110_000;
export const PORTAL_SITE_SCAN_PAGE_DELAY_MIN_MS = 700;
export const PORTAL_SITE_SCAN_PAGE_DELAY_MAX_MS = 1_500;

export type {
  PortalSiteScanQueueItem,
  PortalSiteScanResume,
  PortalSiteScanStopReason,
} from "@/lib/grants/portal-scan-coverage";

export type PortalSiteScanPage = {
  url: string;
  title: string;
  heading: string;
  siteName: string;
  description: string;
  text: string;
  fields: SnapshotField[];
  /** True when the page text was cut at the per-page character cap. */
  textTruncated?: boolean;
  /** True when the page had more form fields than the field cap. */
  fieldsTruncated?: boolean;
  /** True when the page had more candidate links than the link cap. */
  linksTruncated?: boolean;
  /** URL of the grant page that linked to this application form page. */
  applicationFor?: string;
  /** Application links on another website; the scan records them and does not open them. */
  applyLinks?: string[];
  /** Text of an apply button on the page, when the page has no application link. */
  applyControl?: string;
  /** How an application page was read: signed-in browser page or public server fetch. */
  applicationSource?: "browser" | "public";
  /** Official rules, guidelines, instructions or checklist links shown on the page. */
  documentLinks?: PortalSiteScanDocumentLink[];
  /** URL of the grant page that linked to this official document. */
  documentFor?: string;
  /** Label of the official document as shown on the grant page. */
  documentLabel?: string;
  /** How an official document was read: public server fetch from a link. */
  documentSource?: "public";
};

export type PortalSiteScanDocumentLink = {
  url: string;
  text: string;
};

export type PortalSiteScanRunnerResult =
  | {
      status: "ok";
      pages: PortalSiteScanPage[];
      pagesVisited: number;
      linksFound: number;
      truncated: boolean;
      unreadPages: number;
      droppedPages: number;
      stopReason: PortalSiteScanStopReason;
      pagesTextTrimmed: number;
      pagesFieldsTrimmed: number;
      pagesLinksTrimmed: number;
      nextQueue?: PortalSiteScanQueueItem[];
      visitedUrls?: string[];
      message: string;
      startUrl?: string;
    }
  | {
      status: "needs_user" | "error" | "not_configured";
      message: string;
      pageUrl?: string;
    };

export type PortalSiteScanAdmitted = {
  id: string;
  title: string;
  funder: string;
  amountText: string;
  deadline: string;
  url: string;
  eligibilityQuote: string;
};

export type PortalSiteScanSkipped = {
  title: string;
  url: string;
  reason: string;
};

export type PortalSiteScanBuildResult = {
  rows: Record<string, unknown>[];
  admitted: PortalSiteScanAdmitted[];
  skipped: PortalSiteScanSkipped[];
};

export type PortalSiteScanReport = {
  ok: boolean;
  reason: string;
  status: "ok" | "needs_user" | "error" | "not_configured";
  message: string;
  pagesVisited: number;
  linksFound: number;
  truncated: boolean;
  unreadPages: number;
  droppedPages: number;
  stopReason: PortalSiteScanStopReason;
  pagesTextTrimmed: number;
  pagesFieldsTrimmed: number;
  pagesLinksTrimmed: number;
  unreadApplyLinks: number;
  unreadDocumentLinks: number;
  continueQueued: boolean;
  saved: number;
  admitted: PortalSiteScanAdmitted[];
  skipped: PortalSiteScanSkipped[];
  pageUrl?: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function clean(value: unknown, limit = 5_000): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, limit) : "";
}

function cleanText(value: unknown, limit: number): string {
  return typeof value === "string"
    ? value
        .replace(/\r\n?/gu, "\n")
        .replace(/\n{3,}/gu, "\n\n")
        .trim()
        .slice(0, limit)
    : "";
}

function scriptSafeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</gu, "\\u003c")
    .replace(/\u2028|\u2029/gu, "");
}

/**
 * Build the Playwright function Cloudflare Browser Run runs for a site scan.
 * It signs in with the saved login, starts at the grant list link (or the page
 * after sign-in), and reads up to the page limit on that same site.
 */
export function buildPortalSiteScanScript(input: {
  loginUrl: string;
  scanUrl?: string | undefined;
  username: string;
  password: string;
  resume?: PortalSiteScanResume | undefined;
}): string {
  const loginUrl = portalHttpsUrl(input.loginUrl, "sign-in link").toString();
  const scanUrl = input.scanUrl?.trim()
    ? portalHttpsUrl(input.scanUrl, "grant list link").toString()
    : "";
  if (scanUrl && !portalSiteMatches(loginUrl, scanUrl)) {
    throw new Error("Enter a grant list link on the same website as the sign-in page.");
  }
  const sameSite = (value: string): string => {
    if (!value.trim()) return "";
    try {
      const url = portalHttpsUrl(value, "scan link").toString();
      return portalSiteMatches(loginUrl, url) ? url : "";
    } catch {
      return "";
    }
  };
  const resume = sanitizePortalScanResume(input.resume, sameSite);
  const resumeQueue = resume?.queue ?? [];
  const resumeVisited = resume?.visited ?? [];
  const cfg = scriptSafeJson({
    loginUrl,
    loginHost: portalHost(loginUrl),
    scanUrl,
    username: input.username,
    password: input.password,
    maxPages: PORTAL_SITE_SCAN_MAX_PAGES,
    maxText: PORTAL_SITE_SCAN_MAX_TEXT,
    maxFields: PORTAL_SITE_SCAN_MAX_FIELDS,
    maxLinks: PORTAL_SITE_SCAN_MAX_LINKS,
    maxQueueLinks: PORTAL_SCAN_QUEUE_ITEM_LIMIT,
    visitedLimit: PORTAL_SCAN_VISITED_URL_LIMIT,
    stopMessages: PORTAL_SCAN_STOP_MESSAGES,
    timeBudgetMs: PORTAL_SITE_SCAN_TIME_BUDGET_MS,
    minDelayMs: PORTAL_SITE_SCAN_PAGE_DELAY_MIN_MS,
    maxDelayMs: PORTAL_SITE_SCAN_PAGE_DELAY_MAX_MS,
    resumeQueue,
    resumeVisited,
  });
  return String.raw`async ({ page }) => {
  const cfg = ${cfg};
  const startedAt = Date.now();
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const result = (status, message, extra) => Object.assign({ status, message }, extra || {});
  const siteMatches = (a, b) => {
    const first = String(a || "").toLowerCase().replace(/^www\./, "");
    const second = String(b || "").toLowerCase().replace(/^www\./, "");
    if (!first || !second) return false;
    return first === second || first.endsWith("." + second) || second.endsWith("." + first);
  };
  const cleanValue = (value, limit) => String(value || "").replace(/\s+/g, " ").trim().slice(0, limit);
  const cleanLong = (value, limit) => String(value || "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, limit);
  const skipLinkPath = /(?:^|\/)(?:logout|log-out|signout|sign-out|signin|sign-in|login|log-in|subscribe|unsubscribe|newsletter|mailing-list|email-alerts|opt-in|privacy|terms|cookies?|contact|about|donate)(?:\/|$)/i;
  const socialHost = /(?:^|\.)(?:facebook|linkedin|twitter|x|instagram|youtube|tiktok)\.com$/i;
  const normalizeUrl = (raw, base) => {
    try {
      const url = new URL(raw, base);
      if (url.protocol !== "https:") return "";
      url.hash = "";
      for (const key of Array.from(url.searchParams.keys())) {
        if (/^(?:utm_|fbclid$|gclid$|dclid$|msclkid$|mc_cid$|mc_eid$|ref$|referrer$|source$|campaign$)/i.test(key)) {
          url.searchParams.delete(key);
        }
      }
      url.pathname = url.pathname.replace(/\/+$/, "") || "/";
      return url.toString();
    } catch (error) {
      return "";
    }
  };
  const visibleState = () => page.evaluate(() => {
    const isVisible = (el) => {
      if (!el || !el.getClientRects) return false;
      if (!el.getClientRects().length) return false;
      const style = window.getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none";
    };
    const text = String((document.body && document.body.innerText) || "").slice(0, 4000);
    const lower = text.toLowerCase();
    const hasPassword = Array.from(document.querySelectorAll('input[type="password"]')).some(isVisible);
    const hasCaptcha =
      Array.from(
        document.querySelectorAll(
          'iframe[src*="captcha" i], iframe[src*="turnstile" i], iframe[title*="captcha" i], iframe[title*="challenge" i], input[name*="captcha" i], textarea[name*="captcha" i], [data-sitekey]',
        ),
      ).some(isVisible) ||
      lower.includes("i'm not a robot") ||
      lower.includes("i am not a robot") ||
      lower.includes("verify you are human") ||
      lower.includes("verify that you are human") ||
      lower.includes("complete the captcha") ||
      lower.includes("human check");
    const hasMfa =
      Array.from(
        document.querySelectorAll(
          'input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="totp" i], input[name*="mfa" i], input[name*="verification code" i], input[name*="authcode" i]',
        ),
      ).some(isVisible) ||
      lower.includes("one-time code") ||
      lower.includes("one time code") ||
      lower.includes("verification code") ||
      lower.includes("two-factor") ||
      lower.includes("two factor") ||
      lower.includes("2fa") ||
      lower.includes("authenticator app") ||
      lower.includes("verify your identity");
    return {
      url: location.href,
      title: document.title,
      hasPassword,
      hasCaptcha,
      hasMfa,
      text: lower.slice(0, 2000),
    };
  });
  const screen = () => page.evaluate(() => {
    const clean = (v) => String(v || "").replace(/\s+/g, " ").trim();
    const headings = [];
    const nodes = document.querySelectorAll('h1, h2, h3, [role="heading"]');
    for (let i = 0; i < nodes.length && headings.length < 24; i += 1) {
      const value = clean(nodes[i].innerText || nodes[i].textContent).slice(0, 200);
      if (value) headings.push(value);
    }
    return {
      url: location.href,
      title: clean(document.title).slice(0, 300),
      path: location.pathname + location.search,
      headings,
    };
  });
  const grantHeader = /\b(?:grants?|funding|fund(?:s|ed|er)?|awards?|programs?|opportunit(?:y|ies)|microgrants?|eligib\w*)\b/i;
  const settingsHeader = /\b(?:account|accounts|settings?|preferences?|profile|billing|payment methods?|notifications?|email preferences?|password|security|two[- ]factor|2fa|privacy|subscriptions?|team members?|workspace|manage (?:your )?account|edit profile)\b/i;
  const settingsPath = /(?:^|\/)(?:account|accounts|settings?|preferences?|profile|billing|notifications?|password|security|subscriptions?)(?:\/|$)/i;
  const pageRole = (info) => {
    const title = String((info && info.title) || "");
    const headingText = Array.isArray(info && info.headings) ? info.headings.join(" ") : "";
    const header = title + " " + headingText;
    if (grantHeader.test(header)) return "grant";
    if (settingsHeader.test(header)) return "settings";
    const path = String((info && info.path) || "");
    if (path && !grantHeader.test(path) && settingsPath.test(path)) return "settings";
    return "other";
  };
  const capture = () => page.evaluate(
    ({ loginHost, maxText, maxFields, maxLinks }) => {
      const clean = (v) => String(v || "").replace(/\s+/g, " ").trim();
      const textOf = (el) => (el ? clean(el.innerText || el.textContent) : "");
      const byIdsNode = (node) => (node ? textOf(node) : "");
      const byIds = (el, attr) =>
        String(el.getAttribute(attr) || "")
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => byIdsNode(document.getElementById(id)))
          .filter(Boolean)
          .join(" ");
      const labelFor = (el) => {
        let text = "";
        const wrap = el.closest ? el.closest("label") : null;
        if (wrap) text = textOf(wrap);
        if (!text && el.id) {
          const nodes = document.querySelectorAll("label");
          for (let i = 0; i < nodes.length; i += 1) {
            if (nodes[i].getAttribute("for") === el.id) {
              text = textOf(nodes[i]);
              break;
            }
          }
        }
        if (!text) text = byIds(el, "aria-labelledby");
        if (!text) text = clean(el.getAttribute("aria-label") || el.getAttribute("placeholder") || "");
        return { label: text.slice(0, 500), help: byIds(el, "aria-describedby").slice(0, 300) };
      };
      const skipStart = [
        "search",
        "search the site",
        "search this site",
        "search grants",
        "filter",
        "subscribe",
        "newsletter",
        "ask a question",
        "type here",
        "write here",
      ];
      const fields = [];
      let fieldsTruncated = false;
      const nodes = document.querySelectorAll(
        "textarea, input:not([type]), input[type='text'], input[type='email'], input[type='tel'], input[type='url'], input[type='number'], [contenteditable='true'], [role='textbox']",
      );
      for (let i = 0; i < nodes.length; i += 1) {
        const el = nodes[i];
        if (
          el.tagName === "INPUT" &&
          ["hidden", "password", "submit", "button", "reset", "file"].includes(
            String(el.type || "").toLowerCase(),
          )
        ) continue;
        const info = labelFor(el);
        const lowerLabel = info.label.toLowerCase();
        if (info.label.length < 3 || skipStart.some((word) => lowerLabel.startsWith(word))) continue;
        if (fields.length >= maxFields) {
          fieldsTruncated = true;
          break;
        }
        const max = Number(el.getAttribute("maxlength") || 0);
        fields.push({
          label: info.label,
          help: info.help,
          required: !!(el.required || el.getAttribute("aria-required") === "true"),
          maxLength: max > 0 ? max : 0,
          kind:
            el.tagName === "TEXTAREA" ||
            el.getAttribute("contenteditable") === "true" ||
            el.getAttribute("role") === "textbox"
              ? "long"
              : "short",
        });
      }
      const headingNode = document.querySelector('h1, [role="heading"][aria-level="1"]');
      const meta = (name) => {
        const el = document.querySelector("meta[property='" + name + "'], meta[name='" + name + "']");
        return el ? clean(el.getAttribute("content") || "") : "";
      };
      const hostMatches = (a, b) => {
        const first = String(a || "").toLowerCase().replace(/^www\./, "");
        const second = String(b || "").toLowerCase().replace(/^www\./, "");
        if (!first || !second) return false;
        return first === second || first.endsWith("." + second) || second.endsWith("." + first);
      };
      const skipLink = /(?:^|\/)(?:logout|log-out|signout|sign-out|signin|sign-in|login|log-in|subscribe|unsubscribe|newsletter|mailing-list|email-alerts|opt-in|privacy|terms|cookies?|contact|about|donate|account|accounts|settings?|preferences?|profile|billing|notifications?|password|security|subscriptions?)(?:\/|$)/i;
      const skipLinkText = /(?:^|\b)(?:log ?out|sign ?out|log ?in|sign ?in|subscribe(?: to (?:our|the))?(?: newsletter| emails?)?|unsubscribe|newsletter|mailing list|email alerts?|opt[- ]?in|account settings|settings|preferences|billing|notifications?|edit profile)(?:\b|$)/i;
      const footerLinkText = /^(?:about(?: us)?|contact(?: us)?|privacy(?: policy)?|terms(?: of (?:use|service))?|cookie(?: policy| settings)?|donate(?: now)?|follow us)$/i;
      const socialHost = /(?:^|\.)(?:facebook|linkedin|twitter|x|instagram|youtube|tiktok)\.com$/i;
      const grantWord = /(?:grant|fund|program|opportunit|award|microgrant|capital|financ|eligib|apply)/i;
      const grantDetailWord = /(?:grant|fund|program|opportunit|award|microgrant|capital|financ|eligib)/i;
      const applyWord = /\b(?:apply\s+(?:now|here|today|online|for (?:this|the) grant)|start\s+(?:your\s+|the\s+)?application|start\s+applying|begin\s+(?:your\s+|the\s+)?(?:application|applying)|application\s+form|complete\s+(?:your\s+|the\s+)?application|submit\s+(?:your\s+|the\s+)?application)\b|^apply$/i;
      const pageWord = /^(?:next|previous|prev|older|newer|more|page\s*\d+|\d{1,2})$/i;
      const pageHref = /(?:\?|&)(?:page|p|pg|paged|offset)=|\/page\/\d+/i;
      const links = [];
      let linksTruncated = false;
      const externalApplyLinks = [];
      const documentLinks = [];
      const docWord = /\b(?:guidelines?|official rules|rules|instructions|application (?:guide|instructions|requirements|checklist|form)|program guide|funding guide|checklist|required documents|supporting documents|scoring rubric|rubric|review criteria|eligibility requirements?|frequently asked questions|faqs?)\b/i;
      const anchors = document.querySelectorAll("a[href]");
      for (let i = 0; i < anchors.length; i += 1) {
        const el = anchors[i];
        const raw = String(el.href || el.getAttribute("href") || "");
        if (!/^https:/i.test(raw)) continue;
        let parsed;
        try {
          parsed = new URL(raw);
        } catch (error) {
          continue;
        }
        if (socialHost.test(parsed.hostname)) continue;
        const text = clean(
          el.innerText || el.textContent || el.getAttribute("aria-label") || el.title || "",
        ).slice(0, 180);
        const rel = String(el.getAttribute("rel") || "").toLowerCase();
        const trimmedText = text.trim();
        const isApplyLink = applyWord.test(trimmedText);
        if (
          skipLink.test(parsed.pathname + parsed.search) ||
          skipLinkText.test(trimmedText) ||
          footerLinkText.test(trimmedText)
        ) continue;
        const isDocFile = /\.(?:pdf|docx?)(?:$|[?#])/i.test(raw);
        const isDocWord = docWord.test(trimmedText);
        if (
          !isApplyLink &&
          documentLinks.length < 4 &&
          (isDocFile || isDocWord) &&
          (isDocWord ||
            /(?:applications?|grants?|funding|program|guidelines?|instructions|requirements?|checklist|rules?|rubric|criteria|faq|how to apply)/i.test(
              trimmedText,
            ))
        ) {
          const docHref = raw.split("#")[0].slice(0, 600);
          if (!documentLinks.some((entry) => entry.url === docHref)) {
            documentLinks.push({ url: docHref, text: trimmedText.slice(0, 160) });
          }
        }
        if (!isApplyLink && (isDocFile || isDocWord)) continue;
        if (!hostMatches(parsed.hostname, loginHost)) {
          if (isApplyLink && externalApplyLinks.length < 3) {
            const cleanHref = raw.split("#")[0].slice(0, 600);
            if (!externalApplyLinks.includes(cleanHref)) externalApplyLinks.push(cleanHref);
          }
          continue;
        }
        const isPagination =
          rel.includes("next") || rel.includes("prev") || (pageWord.test(text) && pageHref.test(raw));
        const isApplication = isApplyLink && !grantDetailWord.test(text);
        const isGrant = grantWord.test(text) || grantWord.test(parsed.pathname + parsed.search);
        if (!isPagination && !isGrant && !isApplication) continue;
        if (links.length >= maxLinks) {
          linksTruncated = true;
          break;
        }
        links.push({
          href: raw,
          text,
          kind: isPagination ? "page" : isApplication ? "application" : "grant",
        });
      }
      let applyControl = "";
      const controls = document.querySelectorAll(
        "button, [role='button'], input[type='submit'], input[type='button']",
      );
      for (let i = 0; i < controls.length && !applyControl; i += 1) {
        const el = controls[i];
        const label = clean(
          el.innerText || el.value || el.getAttribute("aria-label") || "",
        ).slice(0, 80);
        if (label && applyWord.test(label)) applyControl = label;
      }
      const fullText = String((document.body && document.body.innerText) || "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      return {
        url: location.href,
        title: clean(document.title).slice(0, 300),
        heading: textOf(headingNode).slice(0, 200),
        siteName: meta("og:site_name").slice(0, 160),
        description: (meta("description") || meta("og:description")).slice(0, 600),
        text: fullText.slice(0, maxText),
        textTruncated: fullText.length > maxText,
        fieldsTruncated,
        linksTruncated,
        fields,
        links,
        applyLinks: externalApplyLinks,
        applyControl,
        documentLinks,
      };
    },
    { loginHost: cfg.loginHost, maxText: cfg.maxText, maxFields: cfg.maxFields, maxLinks: cfg.maxLinks },
  );
  try {
    await page.goto(cfg.loginUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    await wait(800);
    let state = await visibleState();
    if (state.hasCaptcha) {
      return result(
        "needs_user",
        "This portal shows a CAPTCHA or human check. AutoGrant does not bypass it. Sign in yourself and use the page reader.",
        { pageUrl: state.url },
      );
    }
    if (state.hasMfa) {
      return result(
        "needs_user",
        "This portal asks for a verification code. Finish that step yourself, then use the page reader.",
        { pageUrl: state.url },
      );
    }
    const form = await page.evaluate(
      ${PORTAL_SIGNIN_EVALUATE_SOURCE},
      { username: cfg.username, password: cfg.password, loginHost: cfg.loginHost },
    );
    if (!form.ok) {
      if (form.reason === "wrong_site") {
        return result(
          "needs_user",
          "The sign-in page moved to another website. AutoGrant did not type your saved login there. Check the sign-in link.",
          { pageUrl: page.url() },
        );
      }
      return result(
        "needs_user",
        "AutoGrant could not find a password box on this sign-in page. Check the sign-in link.",
        { pageUrl: page.url() },
      );
    }
    await page
      .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 12000 })
      .catch(() => null);
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => null);
    await wait(1200);
    state = await visibleState();
    const looksLogin =
      state.hasPassword &&
      (state.text.includes("sign in") ||
        state.text.includes("signin") ||
        state.text.includes("log in") ||
        state.text.includes("login") ||
        state.text.includes("welcome back") ||
        state.url.toLowerCase().includes("login") ||
        state.url.toLowerCase().includes("signin") ||
        state.url.toLowerCase().includes("sign-in"));
    if (state.hasCaptcha) {
      return result(
        "needs_user",
        "This portal asked for a human check after sign-in. AutoGrant stopped and did not go further.",
        { pageUrl: state.url },
      );
    }
    if (state.hasMfa) {
      return result(
        "needs_user",
        "This portal asks for a verification code. Finish that step yourself, then use the page reader.",
        { pageUrl: state.url },
      );
    }
    if (looksLogin) {
      return result(
        "needs_user",
        "AutoGrant could not sign in. Check the saved email and password for this portal.",
        { pageUrl: state.url },
      );
    }

    const start = normalizeUrl(cfg.scanUrl || page.url());
    if (!start) {
      return result("error", "AutoGrant could not use the grant list link. Check the link and try again.");
    }
    let startHost = "";
    try {
      startHost = new URL(start).hostname;
    } catch (error) {
      startHost = "";
    }
    if (!siteMatches(startHost, cfg.loginHost)) {
      return result(
        "needs_user",
        "The grant list link is on another website. AutoGrant did not open it with your saved login.",
        { pageUrl: start },
      );
    }

    const queue = [];
    const droppedLinks = new Set();
    const visited = new Set();
    for (const value of Array.isArray(cfg.resumeVisited) ? cfg.resumeVisited : []) {
      const url = normalizeUrl(value, start);
      if (url) visited.add(url);
    }
    for (const item of Array.isArray(cfg.resumeQueue) ? cfg.resumeQueue : []) {
      const url = normalizeUrl(item && item.url, start);
      if (!url || visited.has(url) || queue.some((entry) => entry.url === url)) continue;
      queue.push({
        url,
        from: normalizeUrl(item && item.from, start),
        application: !!(item && item.application),
      });
    }
    const resumed = queue.length > 0;
    if (!resumed) queue.push({ url: start, from: "", application: false });
    const queued = new Set(visited);
    for (const entry of queue) queued.add(entry.url);
    if (!resumed) queued.add(start);
    const pages = [];
    let linksFound = 0;
    let truncated = false;
    let blockedReason = "";
    let stopReason = "";
    let pagesTextTrimmed = 0;
    let pagesFieldsTrimmed = 0;
    let pagesLinksTrimmed = 0;
    let currentInBrowser = normalizeUrl(page.url());
    let firstPage = !resumed;
    let attempts = 0;

    while (pages.length < cfg.maxPages && queue.length > 0 && attempts < cfg.maxPages * 6) {
      attempts += 1;
      if (Date.now() - startedAt > cfg.timeBudgetMs) {
        truncated = true;
        stopReason = "time_limit";
        break;
      }
      const next = queue.shift();
      const nextUrl = next ? next.url : "";
      if (!next || !nextUrl || visited.has(nextUrl)) continue;
      if (currentInBrowser !== nextUrl) {
        try {
          await page.goto(nextUrl, { waitUntil: "domcontentloaded", timeout: 12000 });
        } catch (error) {
          if (firstPage) throw error;
          continue;
        }
        await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => null);
        const pause = cfg.minDelayMs + Math.floor(Math.random() * (cfg.maxDelayMs - cfg.minDelayMs + 1));
        await wait(pause);
      }
      firstPage = false;
      let pageState = await visibleState();
      let landedHost = "";
      try {
        landedHost = new URL(pageState.url).hostname;
      } catch (error) {
        landedHost = "";
      }
      const skipApplicationWall = () => {
        visited.add(nextUrl);
        currentInBrowser = normalizeUrl(page.url());
      };
      if (!siteMatches(landedHost, cfg.loginHost)) {
        if (next.application) {
          skipApplicationWall();
          continue;
        }
        if (pages.length === 0) {
          return result(
            "needs_user",
            "The grant site opened another website. AutoGrant stopped and did not scan it.",
            { pageUrl: pageState.url },
          );
        }
        blockedReason = "off_site";
        stopReason = "off_site";
        truncated = true;
        break;
      }
      if (pageState.hasCaptcha) {
        if (next.application) {
          skipApplicationWall();
          continue;
        }
        if (pages.length === 0) {
          return result(
            "needs_user",
            "This site shows a CAPTCHA or human check. AutoGrant does not bypass it. Sign in yourself and use the page reader.",
            { pageUrl: pageState.url },
          );
        }
        blockedReason = "captcha";
        stopReason = "captcha";
        truncated = true;
        break;
      }
      if (pageState.hasMfa) {
        if (next.application) {
          skipApplicationWall();
          continue;
        }
        if (pages.length === 0) {
          return result(
            "needs_user",
            "This site asks for a verification code. Finish that step yourself, then use the page reader.",
            { pageUrl: pageState.url },
          );
        }
        blockedReason = "mfa";
        stopReason = "mfa";
        truncated = true;
        break;
      }
      const info = await screen();
      if (!next.application && pageRole(info) === "settings") {
        skipApplicationWall();
        continue;
      }
      if (pageState.hasPassword) {
        if (next.application) {
          skipApplicationWall();
          continue;
        }
        if (pages.length === 0) {
          return result(
            "needs_user",
            "The site sent AutoGrant back to a sign-in page. Check the saved login and the grant list link.",
            { pageUrl: pageState.url },
          );
        }
        blockedReason = "sign_in";
        stopReason = "sign_in";
        truncated = true;
        break;
      }
      const snapshot = await capture();
      const snapshotUrl = normalizeUrl(snapshot.url, nextUrl) || nextUrl;
      if (visited.has(snapshotUrl)) {
        currentInBrowser = normalizeUrl(page.url());
        continue;
      }
      visited.add(nextUrl);
      visited.add(snapshotUrl);
      const pageRecord = {
        url: snapshotUrl,
        title: cleanValue(snapshot.title, 300),
        heading: cleanValue(snapshot.heading, 200),
        siteName: cleanValue(snapshot.siteName, 160),
        description: cleanValue(snapshot.description, 600),
        text: cleanLong(snapshot.text, cfg.maxText),
        fields: Array.isArray(snapshot.fields) ? snapshot.fields.slice(0, cfg.maxFields) : [],
        ...(snapshot.textTruncated ? { textTruncated: true } : {}),
        ...(snapshot.fieldsTruncated ? { fieldsTruncated: true } : {}),
        ...(snapshot.linksTruncated ? { linksTruncated: true } : {}),
        ...(next.application && next.from ? { applicationFor: next.from } : {}),
        ...(Array.isArray(snapshot.applyLinks) && snapshot.applyLinks.length
          ? { applyLinks: snapshot.applyLinks.slice(0, 3) }
          : {}),
        ...(snapshot.applyControl ? { applyControl: cleanValue(snapshot.applyControl, 80) } : {}),
        ...(Array.isArray(snapshot.documentLinks) && snapshot.documentLinks.length
          ? { documentLinks: snapshot.documentLinks.slice(0, 4) }
          : {}),
      };
      pages.push(pageRecord);
      if (snapshot.textTruncated) pagesTextTrimmed += 1;
      if (snapshot.fieldsTruncated) pagesFieldsTrimmed += 1;
      if (snapshot.linksTruncated) pagesLinksTrimmed += 1;
      const links = Array.isArray(snapshot.links) ? snapshot.links : [];
      linksFound += links.length;
      const pageLinks = [];
      const grantLinks = [];
      const applicationLinks = [];
      const applicationHrefs = [];
      for (const link of links) {
        if (!link || typeof link !== "object") continue;
        const href = normalizeUrl(link.href, snapshotUrl);
        if (!href || queued.has(href) || visited.has(href)) continue;
        let host = "";
        let pathAndSearch = "";
        try {
          const linkUrl = new URL(href);
          host = linkUrl.hostname;
          pathAndSearch = linkUrl.pathname + linkUrl.search;
        } catch (error) {
          host = "";
        }
        if (!host || !siteMatches(host, cfg.loginHost)) continue;
        if (socialHost.test(host)) continue;
        if (skipLinkPath.test(pathAndSearch)) continue;
        const application = link.kind === "application";
        if (!next.application && application && applicationHrefs.length < 2) {
          applicationHrefs.push(href);
        }
        if (application && (next.application || applicationLinks.length >= 2)) continue;
        if (queued.size >= cfg.maxQueueLinks) {
          truncated = true;
          if (droppedLinks.size < cfg.maxQueueLinks) droppedLinks.add(href);
          continue;
        }
        queued.add(href);
        if (link.kind === "page") pageLinks.push({ url: href, from: "", application: false });
        else if (application) applicationLinks.push({ url: href, from: snapshotUrl, application: true });
        else grantLinks.push({ url: href, from: "", application: false });
      }
      if (applicationHrefs.length) {
        const existing = Array.isArray(pageRecord.applyLinks) ? pageRecord.applyLinks.slice() : [];
        for (const href of applicationHrefs) {
          if (!existing.includes(href)) existing.push(href);
        }
        pageRecord.applyLinks = existing.slice(0, 3);
      }
      if (pageLinks.length) queue.unshift(...pageLinks);
      if (applicationLinks.length) queue.unshift(...applicationLinks);
      queue.push(...grantLinks);
      currentInBrowser = normalizeUrl(page.url());
    }

    if (queue.length > 0 || droppedLinks.size > 0) {
      truncated = true;
      if (!stopReason) stopReason = pages.length >= cfg.maxPages ? "page_limit" : "queue_limit";
    }
    if (pages.length === 0) {
      return result(
        "error",
        "AutoGrant signed in but could not read any grant page. Check the grant list link and try again.",
        { pageUrl: start },
      );
    }
    let message =
      "Read " + pages.length + " page" + (pages.length === 1 ? "" : "s") + " from the grant site.";
    if (blockedReason && cfg.stopMessages[blockedReason]) {
      message += " " + cfg.stopMessages[blockedReason];
    } else if (truncated) {
      message += " The scan reached its page or time limit.";
    }
    const nextQueue = queue.slice(0, cfg.maxQueueLinks);
    return result("ok", message, {
      pages,
      pagesVisited: pages.length,
      linksFound,
      truncated,
      unreadPages: queue.length + droppedLinks.size,
      droppedPages: droppedLinks.size,
      stopReason,
      pagesTextTrimmed,
      pagesFieldsTrimmed,
      pagesLinksTrimmed,
      ...(truncated && nextQueue.length ? { nextQueue } : {}),
      visitedUrls: Array.from(visited).slice(0, cfg.visitedLimit),
      startUrl: start,
    });
  } catch (error) {
    const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
    return result(
      "error",
      name === "TimeoutError"
        ? "The grant site took too long to answer. Try again in a minute."
        : "AutoGrant could not finish scanning this site. Check the sign-in link and try again.",
      { pageUrl: page.url() },
    );
  }
}`;
}

/** Validate one raw Browser Run site-scan reply. Returns null for a bad shape. */
export function parsePortalSiteScanResult(value: unknown): PortalSiteScanRunnerResult | null {
  const record = asRecord(value);
  if (!record) return null;
  const status = record["status"];
  const message = clean(record["message"], 500);
  const pageUrl = safeHttpsUrl(record["pageUrl"]);
  if (status === "needs_user" || status === "error" || status === "not_configured") {
    return {
      status,
      message: message || "AutoGrant could not scan this site right now.",
      ...(pageUrl ? { pageUrl } : {}),
    };
  }
  if (status !== "ok") return null;
  const rawPages = Array.isArray(record["pages"]) ? record["pages"] : [];
  const pages: PortalSiteScanPage[] = [];
  for (const item of rawPages) {
    if (pages.length >= PORTAL_SITE_SCAN_MAX_PAGES) break;
    const row = asRecord(item);
    if (!row) continue;
    const url = safeHttpsUrl(row["url"]);
    if (!url) continue;
    const rawText = typeof row["text"] === "string" ? row["text"].trim() : "";
    const text = cleanText(row["text"], PORTAL_SITE_SCAN_MAX_TEXT);
    const textTruncated =
      row["textTruncated"] === true || rawText.length > PORTAL_SITE_SCAN_MAX_TEXT;
    const fieldsTruncated = row["fieldsTruncated"] === true;
    const linksTruncated = row["linksTruncated"] === true;
    const fields: SnapshotField[] = [];
    const rawFields = Array.isArray(row["fields"]) ? row["fields"] : [];
    for (const fieldItem of rawFields) {
      if (fields.length >= PORTAL_SITE_SCAN_MAX_FIELDS) break;
      const field = asRecord(fieldItem);
      if (!field) continue;
      const label = clean(field["label"], 500);
      if (label.length < 3) continue;
      const length = Number(field["maxLength"]);
      const maxLength =
        Number.isFinite(length) && length > 0 && length <= 100_000 ? Math.floor(length) : undefined;
      const fieldKind =
        field["kind"] === "short" ? "short" : field["kind"] === "long" ? "long" : undefined;
      fields.push({
        label,
        help: clean(field["help"], 300),
        required: field["required"] === true,
        ...(maxLength ? { maxLength } : {}),
        ...(fieldKind ? { kind: fieldKind } : {}),
      });
    }
    if (!text && fields.length === 0) continue;
    const applicationFor = safeHttpsUrl(row["applicationFor"]);
    const applyLinks = (Array.isArray(row["applyLinks"]) ? row["applyLinks"] : [])
      .map((link) => safeHttpsUrl(link))
      .filter((link): link is string => Boolean(link))
      .filter((link, index, list) => list.indexOf(link) === index)
      .slice(0, 3);
    const applyControl = clean(row["applyControl"], 80);
    const documentLinks: PortalSiteScanDocumentLink[] = [];
    const rawDocumentLinks = Array.isArray(row["documentLinks"]) ? row["documentLinks"] : [];
    for (const item of rawDocumentLinks) {
      if (documentLinks.length >= 4) break;
      const doc = asRecord(item);
      const docUrl = doc ? safeHttpsUrl(doc["url"]) : undefined;
      if (!doc || !docUrl) continue;
      if (documentLinks.some((entry) => entry.url === docUrl)) continue;
      documentLinks.push({ url: docUrl, text: clean(doc["text"], 160) });
    }
    const documentFor = safeHttpsUrl(row["documentFor"]);
    const documentLabel = clean(row["documentLabel"], 160);
    const documentSource = row["documentSource"] === "public" ? ("public" as const) : undefined;
    pages.push({
      url,
      title: clean(row["title"], 300),
      heading: clean(row["heading"], 200),
      siteName: clean(row["siteName"], 160),
      description: clean(row["description"], 600),
      text,
      fields,
      ...(textTruncated ? { textTruncated: true } : {}),
      ...(fieldsTruncated ? { fieldsTruncated: true } : {}),
      ...(linksTruncated ? { linksTruncated: true } : {}),
      ...(applicationFor && applicationFor !== url ? { applicationFor } : {}),
      ...(applyLinks.length ? { applyLinks } : {}),
      ...(applyControl ? { applyControl } : {}),
      ...(documentLinks.length ? { documentLinks } : {}),
      ...(documentFor && documentFor !== url ? { documentFor } : {}),
      ...(documentLabel ? { documentLabel } : {}),
      ...(documentSource ? { documentSource } : {}),
    });
  }
  const pagesVisitedRaw = Number(record["pagesVisited"]);
  const pagesVisited =
    Number.isFinite(pagesVisitedRaw) && pagesVisitedRaw >= 0
      ? Math.floor(pagesVisitedRaw)
      : pages.length;
  const linksRaw = Number(record["linksFound"]);
  const linksFound = Number.isFinite(linksRaw) && linksRaw >= 0 ? Math.floor(linksRaw) : 0;
  const unreadRaw = Number(record["unreadPages"]);
  const unreadPages = Number.isFinite(unreadRaw) && unreadRaw >= 0 ? Math.floor(unreadRaw) : 0;
  const droppedRaw = Number(record["droppedPages"]);
  const droppedPages = Number.isFinite(droppedRaw) && droppedRaw >= 0 ? Math.floor(droppedRaw) : 0;
  const textTrimmedRaw = Number(record["pagesTextTrimmed"]);
  const pagesTextTrimmed =
    Number.isFinite(textTrimmedRaw) && textTrimmedRaw >= 0
      ? Math.floor(textTrimmedRaw)
      : pages.filter((page) => page.textTruncated).length;
  const fieldsTrimmedRaw = Number(record["pagesFieldsTrimmed"]);
  const pagesFieldsTrimmed =
    Number.isFinite(fieldsTrimmedRaw) && fieldsTrimmedRaw >= 0
      ? Math.floor(fieldsTrimmedRaw)
      : pages.filter((page) => page.fieldsTruncated).length;
  const linksTrimmedRaw = Number(record["pagesLinksTrimmed"]);
  const pagesLinksTrimmed =
    Number.isFinite(linksTrimmedRaw) && linksTrimmedRaw >= 0
      ? Math.floor(linksTrimmedRaw)
      : pages.filter((page) => page.linksTruncated).length;
  const stopReason = parsePortalScanStopReason(record["stopReason"]);
  const resume = sanitizePortalScanResume(
    { queue: record["nextQueue"], visited: record["visitedUrls"] },
    (url) => safeHttpsUrl(url) ?? "",
  );
  const nextQueue: PortalSiteScanQueueItem[] = resume?.queue ?? [];
  const visitedUrls = resume?.visited ?? [];
  const startUrl = safeHttpsUrl(record["startUrl"]);
  return {
    status: "ok",
    pages,
    pagesVisited,
    linksFound,
    truncated: record["truncated"] === true,
    unreadPages,
    droppedPages,
    stopReason,
    pagesTextTrimmed,
    pagesFieldsTrimmed,
    pagesLinksTrimmed,
    ...(nextQueue.length ? { nextQueue } : {}),
    ...(visitedUrls.length ? { visitedUrls } : {}),
    message: message || "Read the grant pages on this site.",
    ...(startUrl ? { startUrl } : {}),
  };
}

function safeHttpsUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

const US_STATE_NAMES: Readonly<Record<string, string>> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
  DC: "District of Columbia",
};

const STATE_NAME_ENTRIES = Object.entries(US_STATE_NAMES)
  .map(([code, name]) => ({ code, name }))
  .sort((left, right) => right.name.length - left.name.length);

const MONTH_NUMBERS: Readonly<Record<string, number>> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const MONTH_PATTERN =
  "January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec";
const DATE_TOKEN_SRC =
  "(?:(?:" +
  MONTH_PATTERN +
  ")\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}\\/\\d{1,2}\\/\\d{2,4}|\\d{4}-\\d{2}-\\d{2})";

const LISTING_TITLE =
  /^(?:(?:available|open|current|our|all)\s+)?(?:grants?|funding(?:\s+opportunities)?|programs?|opportunities?|grant\s+(?:opportunities|programs?|directory|listings?)|funding\s+(?:opportunities|programs?)|(?:small[- ]business|business)\s+(?:grants|funding(?:\s+opportunities)?|grant\s+(?:opportunities|programs?|directory)))\s*(?:[-–—|:].*)?$/iu;

const BOILERPLATE_LINE =
  /\b(?:cookie|subscribe to our newsletter|all rights reserved|privacy policy|terms of (?:use|service)|skip to main|javascript|sign in to your account|accept all)\b/iu;

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function isPrivateTerm(value: string, privateTerms: readonly string[]): boolean {
  const lower = value.toLowerCase();
  return privateTerms.some((term) => {
    const needle = term.trim().toLowerCase();
    return needle.length >= 4 && lower.includes(needle);
  });
}

/** Page lines plus heading joins and sentence splits, in source order. */
function scanUnits(text: string): string[] {
  const lines = text
    .split(/\n+/u)
    .map((line) => clean(line))
    .filter(Boolean);
  const units: string[] = [];
  const seen = new Set<string>();
  const add = (value: string) => {
    const line = value.trim();
    if (line.length < 3 || line.length > 2_000 || seen.has(line)) return;
    seen.add(line);
    units.push(line);
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const next = lines[index + 1] ?? "";
    const joined =
      next && line.length <= 60 && !/[.!?]$/u.test(line) && next.length <= 220
        ? `${line}: ${next}`
        : "";
    for (const piece of joined ? [line, joined] : [line]) {
      const sentences: string[] = [];
      for (const part of piece.split(/(?<=[.!?])\s+/u)) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const previous = sentences[sentences.length - 1];
        const joinsZone =
          Boolean(previous) &&
          /\b(?:a|p)\.m\.$/iu.test(previous ?? "") &&
          /^(?:Eastern|Central|Mountain|Pacific|Alaska|Hawaii|Atlantic|UTC|GMT|ET|EST|EDT|CT|CST|CDT|MT|MST|MDT|PT|PST|PDT|AKST|AKDT|HST|AST|ADT|local\s+time)\b/iu.test(
            trimmed,
          );
        const joinsAbbreviation =
          Boolean(previous) &&
          /\b(?:e\.g|i\.e|u\.s|no|st|ft|mt|dr|mr|mrs|ms|jr|sr)\.$/iu.test(previous ?? "");
        if (previous && (joinsZone || joinsAbbreviation)) {
          sentences[sentences.length - 1] = `${previous} ${trimmed}`;
        } else {
          sentences.push(trimmed);
        }
      }
      for (const sentence of sentences) add(sentence);
    }
  }
  return units;
}

/** Body text before related-grant and footer blocks that list other awards. */
function mainPageText(text: string): string {
  const marker =
    /(?:^|\n)\s*(?:you may also (?:be interested in|like)|related (?:grants|programs|opportunities|funding)|similar (?:grants|programs)|recommended (?:grants|for you)|more (?:grants|funding opportunities)|other (?:grants|opportunities))\b[^\n]*/iu;
  const match = marker.exec(text);
  return match && match.index > 400 ? text.slice(0, match.index) : text;
}

function pageGrantTitle(page: PortalSiteScanPage): string {
  const heading = clean(page.heading, 200);
  if (heading.length >= 5 && heading.length <= 160) return heading;
  const raw = clean(page.title, 300);
  const first = raw.split(/\s+[|–—-]\s+/u)[0]?.trim() ?? "";
  const chosen = first.length >= 5 ? first : raw;
  return clean(chosen, 160);
}

function pageFunder(page: PortalSiteScanPage): string {
  const identity = resolveFunderIdentity({
    text: page.text,
    pageUrl: page.url,
    siteName: page.siteName,
  });
  if (identity?.name && !isJunkListingFunder(identity.name)) return identity.name;
  const label = /\b(?:funder|grantor)\s*[:\-–]\s*([^\n]{2,100})/iu.exec(page.text);
  const fromLabel = clean(label?.[1] ?? "", 120);
  if (fromLabel.length >= 2 && !isJunkListingFunder(fromLabel)) return fromLabel;
  const siteName =
    clean(page.siteName, 120)
      .split(/\s+[|–—-]\s+/u)[0]
      ?.trim() ?? "";
  if (siteName.length >= 2 && !isJunkListingFunder(siteName)) return siteName;
  const parts = clean(page.title, 300).split(/\s+[|–—]\s+/u);
  const suffix = parts.length > 1 ? clean(parts[parts.length - 1], 120) : "";
  if (suffix.length >= 2 && !isJunkListingFunder(suffix) && !LISTING_TITLE.test(suffix)) {
    return suffix;
  }
  return portalHost(page.url) || "Grant website";
}

function pageDescription(page: PortalSiteScanPage): string {
  const meta = clean(page.description, 600);
  if (meta.length >= 50 && !BOILERPLATE_LINE.test(meta) && !LISTING_TITLE.test(meta)) return meta;
  const lines = page.text
    .split(/\n+/u)
    .map((line) => clean(line))
    .filter((line) => line.length >= 60 && line.length <= 700);
  for (const line of lines) {
    if (BOILERPLATE_LINE.test(line)) continue;
    if (
      /^(?:deadline|eligibility|award|how to apply|contact|about|subscribe|sign up)\b/iu.test(line)
    ) {
      continue;
    }
    return line.slice(0, 600);
  }
  const units = scanUnits(page.text);
  const sentence = units.find(
    (unit) =>
      unit.length >= 60 &&
      unit.length <= 600 &&
      /\b(?:grant|funding|award|program|small business|business)\b/iu.test(unit) &&
      !BOILERPLATE_LINE.test(unit),
  );
  return sentence ? clean(sentence, 600) : "";
}

function moneyValue(raw: string, suffix: string | undefined): number {
  const base = Number(raw.replace(/,/gu, ""));
  if (!Number.isFinite(base) || base <= 0) return 0;
  const label = (suffix ?? "").toLowerCase();
  const multiplier =
    label === "k" || label === "thousand"
      ? 1_000
      : label === "m" || label === "million"
        ? 1_000_000
        : 1;
  const value = Math.round(base * multiplier);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function parseAmountFromText(text: string): { min: number; max: number } | null {
  const units = scanUnits(text);
  let rangeMin = 0;
  let explicitMin = 0;
  let max = 0;
  const generic: number[] = [];
  const rangePattern =
    /(?:between|from|range(?:s)?(?:\s+from|\s+of)?|awards?(?:\s+range)?\s+(?:from|of)?)\s*\$\s*([\d,.]+)\s*(k|m|million|thousand)?\s*(?:and|to|through|-|–|—)\s*\$?\s*([\d,.]+)\s*(k|m|million|thousand)?/iu;
  const dashRangePattern =
    /\$\s*([\d,.]+)\s*(k|m|million|thousand)?\s*(?:-|–|—|to)\s*\$\s*([\d,.]+)\s*(k|m|million|thousand)?/iu;
  const upToPattern =
    /\b(?:up to|maximum(?: award| grant| funding)?(?: of)?|max(?:imum)?\.?)\s*\$\s*([\d,.]+)\s*(k|m|million|thousand)?/iu;
  const minimumPattern =
    /\bminimum(?: award| grant| funding)?(?: of)?\s*\$\s*([\d,.]+)\s*(k|m|million|thousand)?/iu;
  const labelledPattern =
    /\b(?:award(?:s)?(?:\s+(?:range|amount|of))?|grant(?:s)?(?:\s+of|\s+up to)?|funding(?:\s+of|\s+up to)?|stipend of|check for|amount of)\s*(?:up to\s*)?\$\s*([\d,.]+)\s*(k|m|million|thousand)?/iu;
  const moneyPattern = /\$\s*([\d,.]+)\s*(k|m|million|thousand)?/giu;
  const excluded =
    /\b(?:application|entry|submission)\s+fee\b|\b(?:fee|revenue|sales|income|salary|salaries|tuition|budget|employees?|payroll|profit)\b[^.]{0,25}\$|\$\s*[\d,.]+\s*(?:k|m|million|thousand)?\s*(?:in\s+|per\s+)?(?:annual\s+)?(?:revenue|sales|income|fee|salary|salaries|budget|employees?|payroll|profit)\b|\$\s*[\d,.]+\s*(?:k|m|million|thousand)?[^.]{0,30}\b(?:revenue|sales|income|employees?|payroll|profit)\b|\b(?:awarded|gave|distributed|granted|paid|given)\b[^.]{0,40}\b(?:last year|in 20\d\d|since|to date|in total)\b/iu;
  for (const unit of units) {
    const lower = unit.toLowerCase();
    if (excluded.test(unit)) continue;
    if (
      !/\b(?:grants?|award|funding|stipend|check|amount|maximum|minimum|up to|between|range|apply)\b/iu.test(
        unit,
      )
    ) {
      continue;
    }
    const range = rangePattern.exec(unit) ?? dashRangePattern.exec(unit);
    if (range) {
      const first = moneyValue(range[1] ?? "", range[2]);
      const second = moneyValue(range[3] ?? "", range[4]);
      if (first >= 100 && second >= first) {
        rangeMin = rangeMin > 0 ? Math.min(rangeMin, first) : first;
        max = Math.max(max, second);
      }
    }
    const upTo = upToPattern.exec(unit);
    if (upTo) {
      const value = moneyValue(upTo[1] ?? "", upTo[2]);
      if (value >= 100) max = Math.max(max, value);
    }
    const minimum = minimumPattern.exec(unit);
    if (minimum) {
      const value = moneyValue(minimum[1] ?? "", minimum[2]);
      if (value >= 100) {
        explicitMin = explicitMin > 0 ? Math.min(explicitMin, value) : value;
        max = Math.max(max, value);
      }
    }
    const labelled = labelledPattern.exec(unit);
    if (labelled) {
      const value = moneyValue(labelled[1] ?? "", labelled[2]);
      if (value >= 100) generic.push(value);
    } else {
      moneyPattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = moneyPattern.exec(unit)) !== null) {
        const value = moneyValue(match[1] ?? "", match[2]);
        if (value >= 100 && value <= 1_000_000_000) generic.push(value);
      }
    }
    // "Awards of $5,000 and $10,000" lists tiers in one sentence.
    if (lower.includes("range") && generic.length > 0) {
      const upper = Math.max(...generic);
      const lowerValue = Math.min(...generic);
      if (upper >= lowerValue) {
        max = Math.max(max, upper);
        if (lowerValue < upper)
          rangeMin = rangeMin > 0 ? Math.min(rangeMin, lowerValue) : lowerValue;
      }
    }
  }
  if (max <= 0 && generic.length > 0) {
    const counts = new Map<number, number>();
    for (const value of generic) counts.set(value, (counts.get(value) ?? 0) + 1);
    let best = generic[0]!;
    let bestCount = counts.get(best) ?? 0;
    for (const value of generic) {
      const count = counts.get(value) ?? 0;
      if (count > bestCount) {
        best = value;
        bestCount = count;
      }
    }
    max = best;
  }
  if (max <= 0) return null;
  let min = 0;
  if (rangeMin > 0) min = Math.min(rangeMin, max);
  else if (explicitMin > 0) min = Math.min(explicitMin, max);
  if (min < 100) min = 0;
  return { min, max };
}

function parseDateToken(token: string, fallbackYear: number): string | null {
  const value = clean(token, 60).replace(/\./gu, "");
  const iso = (year: number, month: number, day: number): string | null => {
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return date.toISOString().slice(0, 10);
  };
  let match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (match) return iso(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/u.exec(value);
  if (match) {
    const rawYear = Number(match[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    return iso(year, Number(match[1]), Number(match[2]));
  }
  match = /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/u.exec(value);
  if (match) {
    const month = MONTH_NUMBERS[(match[1] ?? "").toLowerCase()];
    if (!month) return null;
    const year = match[3] ? Number(match[3]) : fallbackYear;
    return iso(year, month, Number(match[2]));
  }
  return null;
}

function datesInSentence(sentence: string): string[] {
  const pattern = new RegExp(DATE_TOKEN_SRC, "giu");
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(sentence)) !== null) out.push(match[0]);
  return out;
}

function sentenceYear(sentence: string, fallbackYear: number): number {
  const match = /\b(20\d{2})\b/u.exec(sentence);
  return match ? Number(match[1]) : fallbackYear;
}

function findOpenWindow(
  text: string,
  now: Date,
): {
  openDate: string | null;
  closeDate: string | null;
  isRolling: boolean;
  closed: boolean;
  explicitOpen: boolean;
  deadlineDetail: DeadlineDetail;
} {
  const units = scanUnits(text);
  const fallbackYear = now.getUTCFullYear();
  const closes: string[] = [];
  const opens: string[] = [];
  const closeUnits: string[] = [];
  const scheduleUnits: string[] = [];
  let isRolling = false;
  let closed = false;
  let explicitOpen = false;

  const closePatterns = [
    new RegExp(
      "\\b(?:deadline|due date|closing date|submission deadline|applications? due|apply by|due by|submit by|must be (?:received|submitted) by|closes?|closing|due(?!\\s+to\\b))\\b[^.\\n]{0,60}?(" +
        DATE_TOKEN_SRC +
        ")",
      "iu",
    ),
    new RegExp(
      "\\b(?:applications?|submissions?|entries?)\\b[^.\\n]{0,20}?\\b(?:are\\s+|is\\s+)?(?:due|close|closes)\\b[^.\\n]{0,40}?(" +
        DATE_TOKEN_SRC +
        ")",
      "iu",
    ),
    new RegExp(
      "\\bapplications?\\b[^.\\n]{0,60}?\\b(?:open|accepted|accepting)\\b[^.\\n]{0,30}?\\b(?:through|thru|until|to)\\b[^.\\n]{0,20}?(" +
        DATE_TOKEN_SRC +
        ")",
      "iu",
    ),
  ];
  const rangePattern = new RegExp(
    "\\b(?:open|available|applications?)\\b[^.\\n]{0,40}?(" +
      DATE_TOKEN_SRC +
      ")\\s*(?:-|–|—|to|through|until)\\s*(" +
      DATE_TOKEN_SRC +
      ")",
    "iu",
  );
  const openPattern = new RegExp(
    "\\b(?:applications? (?:open|opens|will open)|cycle opens?|opens? (?:on|for applications)?|accepting applications (?:from|starting)|available (?:starting|from))\\b[^.\\n]{0,40}?(" +
      DATE_TOKEN_SRC +
      ")",
    "iu",
  );
  const closedPattern =
    /\b(?:no longer accepting (?:applications|submissions)|applications? (?:are|is)?\s*(?:now\s+|currently\s+)?closed|(?:grant|program|funding|cycle) (?:is|are) (?:now\s+|currently\s+)?closed|closed for (?:applications|submissions)|not currently accepting (?:applications|submissions)|(?:current\s+)?status\s*:?\s*closed)\b/iu;
  const rollingPattern =
    /\b(?:rolling\s+(?:applications?|basis|deadline|review|admissions?)|applications?\b[^.]{0,40}\brolling\b|rolling\s+basis)\b/iu;
  const openWording =
    /\b(?:accepting applications|applications? (?:are|is)?\s*open|open for applications|apply now|now accepting|open call|(?:current\s+)?status\s*:?\s*open)\b/iu;

  for (const unit of units) {
    const year = sentenceYear(unit, fallbackYear);
    const closeMatch = closedPattern.exec(unit);
    if (closeMatch) {
      const conditional = /\b(?:when|after|once|until|if|before)\b/iu.test(unit);
      if (!conditional) closed = true;
    }
    const rollingMatch = rollingPattern.exec(unit);
    if (rollingMatch) {
      isRolling = true;
      if (!scheduleUnits.includes(unit)) scheduleUnits.push(unit);
    } else if (
      /\b(?:year[- ]round|ongoing|continuous)\b/iu.test(unit) &&
      /\b(?:applications?|grant|funding|program|apply)\b/iu.test(unit)
    ) {
      isRolling = true;
    }
    if (openWording.test(unit)) explicitOpen = true;

    let rangeFound = false;
    const range = rangePattern.exec(unit);
    if (range) {
      const first = parseDateToken(range[1] ?? "", year);
      const second = parseDateToken(range[2] ?? "", year);
      if (first && second) {
        opens.push(first);
        closes.push(second);
        closeUnits.push(unit);
        rangeFound = true;
      }
    }
    if (!rangeFound) {
      const closesBefore = closes.length;
      for (const pattern of closePatterns) {
        const match = pattern.exec(unit);
        if (!match) continue;
        const value = parseDateToken(match[1] ?? "", year);
        if (value) closes.push(value);
      }
      if (closes.length > closesBefore) closeUnits.push(unit);
    }
    if (
      /\b(?:monthly|quarterly|annual(?:ly)?|yearly|each\s+month|every\s+month|each\s+quarter|every\s+quarter|each\s+year|every\s+year|last\s+day\s+of\s+the\s+month|postmarked\s+by)\b/iu.test(
        unit,
      ) &&
      /\b(?:applications?|apply|submissions?|deadline|due|postmarked|closes?)\b/iu.test(unit) &&
      !scheduleUnits.includes(unit)
    ) {
      scheduleUnits.push(unit);
    }
    const openMatch = openPattern.exec(unit);
    if (openMatch) {
      const value = parseDateToken(openMatch[1] ?? "", year);
      if (value) opens.push(value);
    }
  }

  const closeDate = closes.length ? (closes.slice().sort().at(-1) ?? null) : null;
  const openDate = opens.length ? (opens.slice().sort()[0] ?? null) : null;
  const deadlineSource = [
    ...closeUnits,
    ...scheduleUnits.filter((unit) => !closeUnits.includes(unit)),
  ]
    .slice(0, 4)
    .join("\n");
  const deadlineDetail = resolveDeadlineDetail({
    text: deadlineSource,
    closeDate,
    today: now,
  });
  return {
    openDate,
    closeDate,
    isRolling,
    closed,
    explicitOpen: explicitOpen || Boolean(deadlineDetail.cadence),
    deadlineDetail,
  };
}

function findEligibility(text: string): { eligible: boolean; quote: string; reason: string } {
  const units = scanUnits(text);
  const excludedPattern =
    /\b(?:for[- ]profit(?:\s+(?:businesses|companies|entities|organizations))?\s+(?:are|is)\s+(?:not|ineligible)|not\s+(?:eligible|open)\s+to\s+for[- ]profit|(?:open\s+)?(?:only|exclusively)\s+(?:open\s+to\s+|available\s+to\s+|to\s+|for\s+)?(?:non-?profits?|501\(c\)\(3\)|individuals|students)|must\s+be\s+(?:a\s+)?(?:non-?profit|501\(c\)\(3\))|(?:for\s+)?non-?profits?(?:\s+organizations?)?[^.]{0,20}\bonly\b|non-?profits?\s+only|(?:small[- ]business(?:es)?|business(?:es)?|for[- ]profit)\b[^.]{0,30}\b(?:are|is)?\s*(?:not|aren't|ineligible)\s+(?:eligible|able to apply|permitted))(?!\w)/iu;
  const forProfitPattern = /\bfor[- ]profit\b/iu;
  const businessPattern =
    /\b(?:small[- ]business(?:es)?|business(?:es)?|business owners?|entrepreneurs?|startups?|founders?|companies|corporations?|LLCs?|sole proprietors?)\b/iu;
  const contextPattern =
    /\b(?:eligib\w*|who can apply|who may apply|open to|available to|applicants?|apply if|must be|qualif\w*|can apply|may apply|business(?:es)? (?:in|located|based|operating)|small[- ]business(?:es)? (?:in|located|based|eligible|may|can)|for[- ]profit (?:businesses|companies))\b/iu;

  let excludedQuote = "";
  let positiveQuote = "";
  for (const unit of units) {
    if (excludedPattern.test(unit)) {
      if (!excludedQuote) excludedQuote = clean(unit, 280);
      continue;
    }
    if (positiveQuote) continue;
    const explicitForProfit = forProfitPattern.test(unit);
    const businessSignal = businessPattern.test(unit);
    const context = contextPattern.test(unit);
    if (explicitForProfit && (context || businessSignal)) {
      positiveQuote = clean(unit, 280);
    } else if (businessSignal && context) {
      positiveQuote = clean(unit, 280);
    }
  }
  if (excludedQuote) {
    const nonprofitOnly = /\bnon-?profit|501\(c\)\(3\)(?!\w)/iu.test(excludedQuote);
    return {
      eligible: false,
      quote: excludedQuote,
      reason: nonprofitOnly
        ? "This grant is limited to nonprofit organizations."
        : "The page says for-profit businesses cannot apply.",
    };
  }
  if (!positiveQuote) {
    return {
      eligible: false,
      quote: "",
      reason: "The page does not clearly say a for-profit business can apply.",
    };
  }
  return { eligible: true, quote: positiveQuote, reason: "" };
}

function findDemographicSetAsides(text: string): string[] {
  const units = scanUnits(text);
  const tags = new Set<string>();
  const add = (tag: string, pattern: RegExp, context: RegExp) => {
    if (units.some((unit) => pattern.test(unit) && context.test(unit))) tags.add(tag);
  };
  const context =
    /\b(?:eligib\w*|open to|available to|must be|only|apply if|who can apply|applicants?|business(?:es)?|founders?|entrepreneurs?|owners?|owned)\b/iu;
  add(
    "women_owned",
    /\b(?:women|woman)[- ]owned\b|\bwomen[- ]led\b|\bwomen (?:entrepreneurs?|founders?|business owners?)\b|\bopen (?:only )?to women\b|\bmust be (?:a )?woman\b/iu,
    context,
  );
  add(
    "veteran_owned",
    /\bveteran[- ]owned\b|\bveterans? only\b|\bmust be (?:a )?veteran\b|\bopen (?:only )?to veterans\b|\bwoman veteran/iu,
    context,
  );
  add(
    "military_spouse_owned",
    /\bmilitary spouse(?:s)?\b/iu,
    /\b(?:owned|only|must be|open to|eligib\w*|business(?:es)?)\b/iu,
  );
  add(
    "disability_owned",
    /\bdisability[- ]owned\b|\b(?:founders?|owners?|entrepreneurs?) with (?:a )?disabilit(?:y|ies)\b|\bopen (?:only )?to people with disabilit/iu,
    context,
  );
  add(
    "lgbtq_owned",
    /\blgbtq\w*[- ]owned\b|\blgbtq\w*\+? (?:entrepreneurs?|founders?|business owners?|owned)\b|\bopen (?:only )?to lgbtq/iu,
    context,
  );
  add(
    "black_owned",
    /\bblack[- ]owned\b|\bblack (?:women|entrepreneurs?|founders?|business owners?)\b|\bopen (?:only )?to black\b/iu,
    context,
  );
  add(
    "hispanic_owned",
    /\bhispanic[- ]owned\b|\blatin[oa][- ]owned\b|\b(?:hispanic|latino) (?:entrepreneurs?|founders?|business owners?)\b/iu,
    context,
  );
  add(
    "asian_owned",
    /\basian[- ]owned\b|\basian[- ]american[- ]owned\b|\basian american (?:entrepreneurs?|founders?|business owners?)\b/iu,
    context,
  );
  add("pacific_islander_owned", /\bpacific islander[- ]owned\b|\bnative hawaiian\b/iu, context);
  add(
    "indigenous_owned",
    /\bindigenous[- ]owned\b|\bnative american[- ]owned\b|\bnative[- ]owned\b|\btribal (?:business|enterprise)/iu,
    context,
  );
  add(
    "immigrant_owned",
    /\b(?:immigrant|refugee)[- ]owned\b|\b(?:immigrants?|refugees?) (?:entrepreneurs?|founders?|business owners?)\b/iu,
    context,
  );
  add("minority_owned", /\bminority[- ]owned\b/iu, context);
  add(
    "student_founder",
    /\bstudent[- ]owned\b|\bstudent (?:entrepreneurs?|founders?)\b|\bmust be (?:an? )?(?:enrolled )?student\b|\bstudents? only\b/iu,
    context,
  );
  add(
    "rural",
    /\brural (?:business(?:es)?|entrepreneurs?|founders?|communities)\b/iu,
    /\b(?:only|must be|open to|located in|based in|eligib\w*)\b/iu,
  );
  return Array.from(tags);
}

/** Revenue, sales or employee limits stated on the page, kept as a quote. */
function findSizeLimit(text: string): string {
  const unit = scanUnits(text).find(
    (entry) =>
      /\b(?:annual\s+revenue|revenue|sales|employees?|team size|in business for|operating for)\b/iu.test(
        entry,
      ) &&
      /(?:\$|\b\d)/u.test(entry) &&
      /\b(?:less than|under|below|fewer than|no more than|at most|at least|more than|over|maximum|minimum)\b/iu.test(
        entry,
      ) &&
      !BOILERPLATE_LINE.test(entry),
  );
  return unit ? clean(unit, 280) : "";
}

const LOCAL_PLACE_STOP =
  /^(?:small|business|businesses|grant|grants|program|programs|fund|funds|funding|loan|loans|microgrant|microgrants|application|applications|award|awards|relief|revitalization|improvement|opportunity|initiative|economic|development|office|department|authority|chamber|coalition|services|service|eligibility|resources?)$/iu;

const NOT_A_PLACE =
  /^(?:the|this|that|our|your|united\s+states|u\.?s\.?a?|usa|america|nationwide|statewide|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|spring|summer|fall|autumn|winter)$/iu;

function cleanPlaceName(raw: string): string {
  const words = clean(raw, 80)
    .replace(/[.,;:]+$/u, "")
    .split(/\s+/u)
    .filter(Boolean);
  while (words.length && LOCAL_PLACE_STOP.test(words[words.length - 1]!)) words.pop();
  const name = words
    .join(" ")
    .replace(/^The\s+/u, "")
    .trim();
  if (name.length < 2 || name.length > 60) return "";
  if (NOT_A_PLACE.test(name)) return "";
  if (
    STATE_NAME_ENTRIES.some(
      (entry) =>
        entry.name.toLowerCase() === name.toLowerCase() || entry.code === name.toUpperCase(),
    )
  ) {
    return "";
  }
  return name;
}

function findLocalPlaces(
  units: string[],
  contextPattern: RegExp,
): { cities: string[]; counties: string[]; quote: string } {
  const cities = new Set<string>();
  const counties = new Set<string>();
  let quote = "";
  const localPattern =
    /\b(?:city of|county of|town of|village of|borough of|parish of|zip codes?|metro(?:politan)? area|local\s+area|city limits|county limits|within (?:the )?(?:city|town|county|village)|inside (?:the )?(?:city|town|county)|(?:residents?|businesses?|companies|organizations?|applicants?|founders?)\s+(?:located\s+|based\s+)?in\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(?:county|city|area))\b/u;
  const stateNamesPattern = STATE_NAME_ENTRIES.map((entry) =>
    entry.name.replace(/\s+/gu, "\\s+"),
  ).join("|");
  const cityStatePattern = new RegExp(
    `\\b(?:in|of|within)\\s+([A-Z][A-Za-z'’.-]*(?:\\s+[A-Z][A-Za-z'’.-]*){0,2})(?=\\s*,\\s*(?:${stateNamesPattern}|[A-Z]{2})\\b)`,
    "gu",
  );
  const addCity = (raw: string): boolean => {
    const name = cleanPlaceName(raw);
    if (!name) return false;
    if (/\b(?:county|parish|borough)\b/iu.test(name)) return false;
    if (cities.has(name)) return true;
    cities.add(name);
    return true;
  };
  for (const unit of units) {
    if (!contextPattern.test(unit)) continue;
    let matched = localPattern.test(unit);
    const cityPatterns = [
      /\b(?:[Cc]ity|[Tt]own|[Vv]illage|[Bb]orough|[Tt]ownship)\s+(?:limits?\s+)?of\s+([A-Z][A-Za-z'’.-]*(?:\s+(?:[A-Z][A-Za-z'’.-]*|of|the)){0,3})/gu,
      /\b([A-Z][A-Za-z'’.-]*(?:\s+[A-Z][A-Za-z'’.-]*){0,2})\s+(?:[Cc]ity|[Tt]own|[Vv]illage)\s+limits?\b/gu,
      /\b(?:located|based|headquartered|operating)\s+(?:in|at)\s+([A-Z][A-Za-z'’.-]*(?:\s+[A-Z][A-Za-z'’.-]*){0,2})/gu,
      /\b(?:serv(?:e|es|ing)|open\s+to|available\s+to)\b[^.;]{0,50}?\b(?:in|within|of)\s+([A-Z][A-Za-z'’.-]*(?:\s+[A-Z][A-Za-z'’.-]*){0,2})/gu,
      /\b(?:businesses?|companies?|residents?|organizations?|applicants?|founders?)\b[^.;]{0,40}?\b(?:in|within)\s+([A-Z][A-Za-z'’.-]*(?:\s+[A-Z][A-Za-z'’.-]*){0,2})/gu,
      cityStatePattern,
    ];
    for (const pattern of cityPatterns) {
      for (const match of unit.matchAll(pattern)) {
        if (addCity(match[1] ?? "")) matched = true;
      }
    }
    for (const match of unit.matchAll(
      /\bCounty\s+of\s+([A-Z][A-Za-z'’.-]*(?:\s+[A-Z][A-Za-z'’.-]*){0,3})/gu,
    )) {
      const name = cleanPlaceName(match[1] ?? "");
      if (!name) continue;
      counties.add(`${name} County`);
      matched = true;
    }
    for (const match of unit.matchAll(
      /\b([A-Z][A-Za-z'’.-]*(?:\s+[A-Z][A-Za-z'’.-]*){0,2})\s+County\b/gu,
    )) {
      const name = cleanPlaceName(match[1] ?? "");
      if (!name || /^County$/iu.test(name)) continue;
      counties.add(`${name} County`);
      matched = true;
    }
    if (matched && !quote) quote = clean(unit, 280);
  }
  return {
    cities: Array.from(cities).slice(0, 12),
    counties: Array.from(counties).slice(0, 12),
    quote,
  };
}

function findGeography(text: string): {
  states: string[];
  cities: string[];
  counties: string[];
  level: "national" | "state_specific" | "local";
  restriction: string | null;
  stated: boolean;
  quote: string;
} {
  const units = scanUnits(text);
  const nationalPattern =
    /\b(?:nationwide|nation-?wide|all\s+50\s+states|throughout\s+the\s+(?:u\.?s\.?a?\.?|united states)|anywhere\s+in\s+the\s+(?:u\.?s\.?a?\.?|united states)|(?:u\.?s\.?a?\.?|united states)[- ]based\s+(?:business(?:es)?|small business(?:es)?|compan(?:y|ies)|organizations?|entities|entrepreneurs?|applicants?|founders?|owners?|business owners?|startups?|residents?|individuals?)|businesses?\s+(?:in|across)\s+the\s+(?:u\.?s\.?a?\.?|united states)|open\s+to\s+(?:applicants?\s+)?(?:in\s+)?(?:the\s+)?(?:u\.?s\.?a?\.?|united states)|(?:u\.?s\.?|us)[- ]wide|open\s+to\s+all\s+(?:u\.?s\.?|us))\b/iu;
  const contextPattern =
    /\b(?:located|based|headquartered|reside|residents?|operat(?:e|es|ing)|businesses?\s+in|companies?\s+in|open to|available to|serv(?:e|es|ing)|eligib\w*|must be|counties?|state of|across|throughout|(?:city|town|village|borough|township|county|parish)\s+(?:of|limits?))\b/iu;
  const states = new Set<string>();
  const localPlaces = findLocalPlaces(units, contextPattern);
  const hasLocal = localPlaces.cities.length > 0 || localPlaces.counties.length > 0;
  let quote = "";
  let stated = false;

  for (const unit of units) {
    const national = nationalPattern.test(unit);
    if (!hasLocal && national && contextPattern.test(unit)) {
      return {
        states: ["ALL"],
        cities: [],
        counties: [],
        level: "national",
        restriction: null,
        stated: true,
        quote: clean(unit, 280),
      };
    }
    if (!contextPattern.test(unit)) continue;
    const found: string[] = [];
    for (const entry of STATE_NAME_ENTRIES) {
      const pattern = new RegExp(`\\b${entry.name.replace(/\s+/gu, "\\s+")}\\b`, "iu");
      if (pattern.test(unit)) found.push(entry.code);
    }
    const codePatterns = [
      /\b(?:state of|located in|based in|businesses in|residents of|throughout|serving|serves)\s+([A-Z]{2})\b/gu,
      /,\s*([A-Z]{2})(?=\s|$|[,.;])/gu,
      /\b([A-Z]{2})\s+(?:businesses|residents|companies|organizations|nonprofits|entrepreneurs|applicants)\b/gu,
    ];
    for (const pattern of codePatterns) {
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(unit)) !== null) {
        const code = match[1] ?? "";
        if (US_STATE_NAMES[code]) found.push(code);
      }
    }
    if (found.length > 0) {
      for (const code of found) states.add(code);
      if (!quote) quote = clean(unit, 280);
      stated = true;
    }
  }
  if (hasLocal) {
    const localStates = Array.from(states);
    return {
      states: localStates,
      cities: localPlaces.cities,
      counties: localPlaces.counties,
      level: "local",
      restriction:
        localPlaces.cities.length && localPlaces.counties.length
          ? "local"
          : localPlaces.cities.length
            ? "city"
            : "county",
      stated: true,
      quote: localPlaces.quote || quote,
    };
  }
  if (states.size > 0) {
    return {
      states: Array.from(states),
      cities: [],
      counties: [],
      level: "state_specific",
      restriction: "state",
      stated: true,
      quote,
    };
  }
  const localPattern =
    /\b(?:city of|county of|town of|village of|borough of|parish of|zip codes?|metro(?:politan)? area|local\s+area|city limits|county limits|within (?:the )?(?:city|town|county|village)|inside (?:the )?(?:city|town|county)|(?:residents?|businesses?|companies|organizations?|applicants?|founders?)\s+(?:located\s+|based\s+)?in\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(?:county|city|area))\b/u;
  let localQuote = "";
  for (const unit of units) {
    if (!contextPattern.test(unit)) continue;
    if (localPattern.test(unit)) {
      localQuote = clean(unit, 280);
      break;
    }
  }
  if (localQuote) {
    return {
      states: [],
      cities: [],
      counties: [],
      level: "local",
      restriction: "local",
      stated: true,
      quote: localQuote,
    };
  }
  return {
    states: ["ALL"],
    cities: [],
    counties: [],
    level: "national",
    restriction: null,
    stated: false,
    quote: "",
  };
}

function findFunderKind(
  page: PortalSiteScanPage,
  funder: string,
  sponsorType?: SponsorType,
): {
  funderType: string;
  poolTier: "foundation" | "state_territory" | "corporate_diversity";
  grantTier: "Federal" | "State" | "Local" | "Foundation";
} {
  if (sponsorType === "federal_agency") {
    return { funderType: "government", poolTier: "state_territory", grantTier: "Federal" };
  }
  if (sponsorType === "state_agency" || sponsorType === "government_agency") {
    return { funderType: "government", poolTier: "state_territory", grantTier: "State" };
  }
  if (sponsorType === "local_government" || sponsorType === "tribal_government") {
    return { funderType: "government", poolTier: "state_territory", grantTier: "Local" };
  }
  if (
    sponsorType === "private_foundation" ||
    sponsorType === "community_foundation" ||
    sponsorType === "corporate_foundation"
  ) {
    return { funderType: "private_foundation", poolTier: "foundation", grantTier: "Foundation" };
  }
  if (sponsorType === "corporation") {
    return { funderType: "corporate", poolTier: "corporate_diversity", grantTier: "Foundation" };
  }
  if (
    sponsorType === "nonprofit" ||
    sponsorType === "university" ||
    sponsorType === "industry_association" ||
    sponsorType === "public_private_partnership"
  ) {
    return { funderType: "nonprofit", poolTier: "foundation", grantTier: "Foundation" };
  }
  const host = portalHost(page.url);
  const combined = `${funder} ${page.siteName} ${host}`;
  const government =
    host.endsWith(".gov") ||
    /\b(?:department|state of|city of|county of|agency|commission|authority|office of|administration)\b/iu.test(
      combined,
    );
  if (government) {
    if (
      /\b(?:federal|united states department|u\.s\. department|u\.s\.? small business administration|sba)\b/iu.test(
        combined,
      )
    ) {
      return { funderType: "government", poolTier: "state_territory", grantTier: "Federal" };
    }
    if (/\b(?:city of|county of|town of|village of|local)\b/iu.test(combined)) {
      return { funderType: "government", poolTier: "state_territory", grantTier: "Local" };
    }
    return { funderType: "government", poolTier: "state_territory", grantTier: "State" };
  }
  if (/\bfoundation\b/iu.test(combined)) {
    return { funderType: "private_foundation", poolTier: "foundation", grantTier: "Foundation" };
  }
  return { funderType: "nonprofit", poolTier: "foundation", grantTier: "Foundation" };
}

function normalizeQuestionKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "")
    .slice(0, 240);
}

/** FAQ headings and page section titles are not application questions. */
function informationalPrompt(question: string): boolean {
  const text = question.trim();
  if (/[?]$/u.test(text)) {
    if (!/\b(?:you|your|you're|you'll)\b/iu.test(text)) return true;
    return false;
  }
  if (
    /\b(?:describe|explain|tell us|share|provide|list|outline|summar|detail|your)\b/iu.test(text)
  ) {
    return false;
  }
  return true;
}

const REQUIRED_DOCS_HEADING =
  /\b(?:(?:required|supporting|application|submission|upload|needed|necessary)\s+(?:documents?|documentation|materials?|files?|attachments?|requirements?|checklist|information)|(?:documents?|materials?|files?)\s+(?:you(?:'ll| will)?\s+need|required|needed|to\s+(?:submit|upload|provide|include))|what\s+(?:to|you(?:'ll| will)?)\s+(?:submit|upload|include|provide|need)|application\s+checklist|checklist\s+of\s+(?:required\s+)?(?:documents?|materials?))\b/iu;
const REQUIRED_DOCS_OPTIONAL =
  /\b(?:optional|not required|not mandatory|not needed|not necessary|no need|do not (?:need|have) to|don't (?:need|have) to|if you have|if available|if (?:applicable|needed|required)|may need|might need|could need|can be required|may (?:also )?(?:submit|include|upload))\b/iu;
const REQUIRED_DOCS_CONTEXT =
  /\b(?:required?|submit(?:ted|ting)?|upload(?:ed|ing)?|attach(?:ed|ing)?|include(?:d|ing)?|provide(?:d|ing)?|prepare|send|bring|have ready|you(?:'ll| will) need|checklist|application (?:must|should|needs?)|apply(?:ing)? (?:requires?|needs?))\b/iu;
const DOC_OBJECT_WORD =
  /\b(?:w-?9|id|identification|licenses?|permits?|receipts?|registrations?|certificates?|letters?|statements?|returns?|financials?|plans?|decks?|budget|insurance|quotes?|invoices?|contracts?|agreements?|resumes?|cvs?|transcripts?|documentation|proof|photos?|filings?|articles|bylaws|ein|uei|duns|entity|resale|tax|payroll|wages|leases?|mou|references?|recommendations?|bank|credit|balance)\b/iu;

function documentKey(label: string): string {
  return label
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/s$/u, "") : word))
    .join("");
}

/** Pull required documents from a "Required documents" heading or bullet list. */
function listedRequiredDocuments(text: string): string[] {
  const lines = String(text ?? "")
    .split(/\r?\n/u)
    .map((line) => line.replace(/\s+/gu, " ").trim());
  const results: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    if (results.length >= 12) return;
    let label = clean(value, 120)
      .replace(/^(?:[-*•–—▪◦]|\d{1,2}[.)]|[a-z][.)])\s+/iu, "")
      .replace(/[.;]+$/u, "")
      .trim();
    const sentenceBreak = /^(.{3,90}?)[.:]\s+[A-Z0-9(]/u.exec(label);
    if (sentenceBreak) label = (sentenceBreak[1] ?? "").trim();
    if (label.length < 3 || label.length > 110) return;
    if (/^(?:a|an|the)\s/iu.test(label)) return;
    if (
      /^(?:startups?|businesses|applicants?|owners?|organizations?|entities|those|new|existing|for-profit|nonprofits?|companies|individuals)\b/iu.test(
        label,
      )
    ) {
      return;
    }
    if (/\?/u.test(label) || REQUIRED_DOCS_OPTIONAL.test(label)) return;
    const key = documentKey(label);
    if (!key || seen.has(key)) return;
    seen.add(key);
    results.push(label);
  };
  const bulletPattern = /^(?:[-*•–—▪◦]|\d{1,2}[.)]|[a-z][.)])\s+/iu;
  for (let index = 0; index < lines.length && results.length < 12; index += 1) {
    const line = lines[index] ?? "";
    if (!REQUIRED_DOCS_HEADING.test(line)) continue;
    const inline = line.replace(/^[^:]{0,90}:\s*/u, "");
    if (inline !== line && /[;,]/u.test(inline) && !/\?$/u.test(line)) {
      for (const part of inline.split(/;\s*|,\s*(?:and\s+)?|\s+and\s+/u)) push(part);
    }
    let count = 0;
    for (
      let next = index + 1;
      next < lines.length && next <= index + 45 && results.length < 12;
      next += 1
    ) {
      const raw = lines[next] ?? "";
      if (!raw) {
        if (count > 0) break;
        continue;
      }
      if (count > 0 && raw.length > 160) break;
      const bullet = bulletPattern.test(raw);
      const itemLike =
        bullet ||
        (raw.length <= 58 &&
          /^[A-Z0-9(]/u.test(raw) &&
          DOC_OBJECT_WORD.test(raw) &&
          !REQUIRED_DOCS_HEADING.test(raw) &&
          !/[.!?,;:]$/u.test(raw) &&
          !/\.\s+[A-Z0-9(]/u.test(raw) &&
          !/^(?:a|an|the|to|for|if|you|your|this|these|all|submit|applicants?|businesses?)\b/iu.test(
            raw,
          ));
      if (!itemLike) {
        // A short title-case line after the list starts the next section.
        const sectionTitle =
          count > 0 &&
          raw.length <= 80 &&
          /^[A-Z][A-Za-z0-9&/'-]*(?:\s+(?:[A-Z][A-Za-z0-9&/'-]*|and|of|or|the|for|to|in|on))*$/u.test(
            raw,
          ) &&
          !/[.:;!?]$/u.test(raw);
        if (sectionTitle) break;
        if (count === 0 && next - index > 3) break;
        continue;
      }
      push(raw);
      count += 1;
    }
  }
  return results;
}

function collectQuestions(
  page: PortalSiteScanPage,
  pageUrl: string,
  privateTerms: readonly string[],
  applicationPages: readonly PortalSiteScanPage[] = [],
): { prompts: SectionPrompt[]; criteria: SectionCriterion[]; requiredDocuments: string[] } {
  const snapshot = {
    url: pageUrl,
    title: page.title,
    text: page.text,
    fields: page.fields,
  };
  const appSnapshots = applicationPages.map((appPage) => ({
    url: appPage.url,
    title: appPage.title,
    text: appPage.text,
    fields: appPage.fields,
  }));
  const fieldPrompts = [...appSnapshots, snapshot].flatMap((entry) =>
    pageSnapshotFieldQuestions(entry).map((prompt) => {
      const { userProvided: _userProvided, ...rest } = prompt;
      return rest;
    }),
  );
  const sections = [...applicationPages, page].map((entry) => ({
    page: entry,
    section: extractSectionRequirements(entry.text, {
      sourceUrl: entry.url,
      maxPrompts: 60,
      maxDocuments: 12,
    }),
    lineParsed: pageSnapshotQuestions({
      url: entry.url,
      title: entry.title,
      text: entry.text,
      fields: entry.fields,
    }),
  }));
  const prompts: SectionPrompt[] = [];
  const promptKeys = new Set<string>();
  const addPrompt = (prompt: Omit<SectionPrompt, "userProvided">) => {
    if (prompts.length >= 60) return;
    if (isPrivateTerm(`${prompt.question} ${prompt.evidenceQuote}`, privateTerms)) return;
    const key = normalizeQuestionKey(prompt.question);
    if (!key || promptKeys.has(key)) return;
    promptKeys.add(key);
    prompts.push(prompt);
  };
  for (const prompt of fieldPrompts) addPrompt(prompt);
  for (const entry of sections) {
    for (const prompt of entry.section.prompts) {
      const { userProvided: _userProvided, ...rest } = prompt;
      if (informationalPrompt(rest.question)) continue;
      addPrompt(rest);
    }
  }
  for (const entry of sections) {
    for (const prompt of entry.lineParsed.prompts) {
      const { userProvided: _userProvided, ...rest } = prompt;
      if (informationalPrompt(rest.question)) continue;
      addPrompt(rest);
    }
  }

  const criteria: SectionCriterion[] = [];
  const criterionByKey = new Map<string, SectionCriterion>();
  const addCriterion = (criterion: Omit<SectionCriterion, "userProvided">) => {
    if (isPrivateTerm(`${criterion.criterion} ${criterion.evidenceQuote}`, privateTerms)) return;
    const key = normalizeQuestionKey(criterion.criterion);
    if (!key) return;
    const existing = criterionByKey.get(key);
    if (existing) {
      // The page outline and the line reader can find the same criterion. Keep
      // the published weight whichever pass found it.
      if (existing.weightPercent === undefined && criterion.weightPercent !== undefined) {
        existing.weightPercent = criterion.weightPercent;
      }
      if (!existing.sourceUrl && criterion.sourceUrl) existing.sourceUrl = criterion.sourceUrl;
      if (existing.evidenceQuote.length < 20 && criterion.evidenceQuote) {
        existing.evidenceQuote = criterion.evidenceQuote;
      }
      return;
    }
    if (criteria.length >= 30) return;
    const copy: SectionCriterion = { ...criterion };
    criterionByKey.set(key, copy);
    criteria.push(copy);
  };
  for (const entry of sections) {
    for (const criterion of entry.section.criteria) {
      const { userProvided: _userProvided, ...rest } = criterion;
      addCriterion(rest);
    }
  }
  for (const entry of sections) {
    for (const criterion of entry.lineParsed.criteria) {
      const { userProvided: _userProvided, ...rest } = criterion;
      addCriterion(rest);
    }
  }

  const requiredDocuments: string[] = [];
  const documentKeys: string[] = [];
  const addDocument = (value: string) => {
    const label = clean(
      String(value ?? "")
        .replace(/^(?:Attachment|Required document):\s*/iu, "")
        .replace(/[.;]+$/u, ""),
      140,
    );
    const key = documentKey(label);
    if (!label || label.length < 2 || !key) return;
    const known = documentKeys.findIndex(
      (existing) => existing === key || (key.length >= 2 && existing.includes(key)),
    );
    if (known >= 0) return;
    const shorter = documentKeys.findIndex(
      (existing) => existing.length >= 3 && key.includes(existing),
    );
    if (shorter >= 0) {
      documentKeys[shorter] = key;
      requiredDocuments[shorter] = label;
      return;
    }
    if (requiredDocuments.length >= 12) return;
    documentKeys.push(key);
    requiredDocuments.push(label);
  };
  const DOC_QUESTION =
    /^(?:do|does|is|are|can|should|could|would|will|what|when|where|which|who|why|how)\b/iu;
  // Read explicit document lists first so prose matches cannot fill the cap.
  for (const entry of sections) {
    for (const item of listedRequiredDocuments(entry.page.text)) addDocument(item);
  }
  for (const entry of sections) {
    for (const item of extractAdministrativeRequirementsReport(entry.page.text, {
      sourceUrl: entry.page.url,
      maxPerCategory: 8,
      maxTotal: 60,
    }).items) {
      if (item.category !== "attachment") continue;
      const quote = String(item.evidenceQuote ?? "").trim();
      if (/\?/u.test(quote) || DOC_QUESTION.test(quote)) continue;
      if (REQUIRED_DOCS_OPTIONAL.test(quote)) continue;
      if (!REQUIRED_DOCS_CONTEXT.test(quote)) continue;
      addDocument(item.label);
    }
  }

  return { prompts, criteria, requiredDocuments };
}

/**
 * Turn a public application form read by the server (no saved login) into a
 * form page attached to its grant. Only exact "Form question:" lines from the
 * public form reader become fields; a login wall or script-only form yields
 * nothing and the row keeps its plain outside-link note.
 */
export function buildPublicApplicationPage(input: {
  url: string;
  parentUrl: string;
  grantTitle?: string | undefined;
  documents: ReadonlyArray<{ text: string }>;
}): PortalSiteScanPage | null {
  const url = safeHttpsUrl(input.url);
  const parentUrl = safeHttpsUrl(input.parentUrl);
  if (!url || !parentUrl) return null;
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const doc of input.documents) {
    for (const line of String(doc.text ?? "").split(/\r?\n/u)) {
      const match = /^Form question:\s*(.+)$/iu.exec(line.trim());
      if (!match) continue;
      const label = clean(match[1] ?? "", 480);
      const key = label.toLowerCase();
      if (label.length < 8 || seen.has(key)) continue;
      seen.add(key);
      labels.push(label);
    }
  }
  if (labels.length === 0) return null;
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./iu, "");
  } catch {
    host = "";
  }
  return {
    url,
    title: clean(input.grantTitle, 160) || "Application form",
    heading: "",
    siteName: host,
    description: "",
    text: "",
    fields: labels.slice(0, 40).map((label) => ({ label, help: "", required: false })),
    applicationFor: parentUrl,
    applicationSource: "public",
  };
}

/**
 * Turn a public official rules or guidelines file read by the server (no saved
 * login) into a document page attached to its grant. The file's rules and
 * required documents merge into the grant row; a short or empty read yields
 * nothing and the row keeps the plain document-link note.
 */
export function buildPublicDocumentPage(input: {
  url: string;
  parentUrl: string;
  label?: string | undefined;
  documents: ReadonlyArray<{ text: string }>;
}): PortalSiteScanPage | null {
  const url = safeHttpsUrl(input.url);
  const parentUrl = safeHttpsUrl(input.parentUrl);
  if (!url || !parentUrl) return null;
  const text = input.documents
    .map((doc) => cleanText(doc.text, PORTAL_SITE_SCAN_MAX_TEXT))
    .filter(Boolean)
    .join("\n\n")
    .slice(0, PORTAL_SITE_SCAN_MAX_TEXT);
  if (text.replace(/\s+/gu, "").length < 80) return null;
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./iu, "");
  } catch {
    host = "";
  }
  const label = clean(input.label, 160);
  return {
    url,
    title: label || "Official guidelines",
    heading: "",
    siteName: host,
    description: "",
    text,
    fields: [],
    documentFor: parentUrl,
    ...(label ? { documentLabel: label } : {}),
    documentSource: "public",
  };
}

const FEE_PATTERN =
  /\b(?:application|entry|submission|administrative|processing|registration|admin)\s+fees?\b/iu;
const FEE_REQUIRED_PATTERN =
  /\$\s*\d{1,4}(?:\.\d{2})?\s+(?:non-?refundable\s+)?(?:application|entry|submission|administrative|processing|registration|admin)\s+fee\b/iu;
const FEE_NEGATED_PATTERN = /\b(?:no|not|none|free|waived|waive|without|never)\b/iu;

function requiresEntryFee(text: string): boolean {
  for (const unit of scanUnits(text)) {
    if (FEE_REQUIRED_PATTERN.test(unit)) return true;
    if (FEE_PATTERN.test(unit) && !FEE_NEGATED_PATTERN.test(unit)) return true;
  }
  return false;
}

function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function urlSlug(value: string, limit = 32): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, limit) || "grant"
  );
}

function scanGrantId(pageUrl: string): string {
  let host = "site";
  let lastPath = "grant";
  try {
    const url = new URL(pageUrl);
    host = portalHost(url.toString()) || "site";
    const segments = url.pathname.split("/").filter(Boolean);
    lastPath = segments.at(-1) ?? "grant";
  } catch {
    // Keep the defaults for an unexpected URL.
  }
  return `portal-scan-${urlSlug(host, 24)}-${urlSlug(lastPath, 28)}-${stableHash(pageUrl)}`;
}

function amountLabel(min: number, max: number): string {
  const format = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;
  return min > 0 && min < max ? `${format(min)} to ${format(max)}` : `up to ${format(max)}`;
}

function ensureSentence(value: string): string {
  const text = clean(value, 700);
  if (!text) return "";
  return /[.!?]$/u.test(text) ? text : `${text}.`;
}

export function pageLooksLikeListing(title: string): boolean {
  return LISTING_TITLE.test(title);
}

function pageLooksLikeApplicationOnly(title: string): boolean {
  return /^(?:apply(?:\s+(?:now|for|here|online))?|application|start your application|submit an application)\b/iu.test(
    title,
  );
}

/**
 * Turn scanned pages into shared `site_grants` rows. Every row carries only
 * facts read from its own page, points at that page, and passes the same open,
 * non-dilutive, draftable and free-to-enter checks as the feed. A page that
 * fails a check is skipped with a plain reason for the owner.
 */
export function buildPortalScanSiteGrantRows(input: {
  pages: readonly PortalSiteScanPage[];
  now?: Date;
  privateTerms?: readonly string[];
  removedIds?: ReadonlySet<string>;
}): PortalSiteScanBuildResult {
  const removedIds = input.removedIds ?? removedGrantIds;
  const now = input.now ?? new Date();
  const checkedOn = now.toISOString().slice(0, 10);
  const nowIso = now.toISOString();
  const privateTerms = (input.privateTerms ?? []).filter(Boolean);
  const rows: Record<string, unknown>[] = [];
  const admitted: PortalSiteScanAdmitted[] = [];
  const skipped: PortalSiteScanSkipped[] = [];
  const seenIds = new Set<string>();
  const seenListings = new Set<string>();
  const seenUrls = new Set<string>();
  const applicationPagesFor = new Map<string, PortalSiteScanPage[]>();
  for (const page of input.pages) {
    if (!page.applicationFor || page.applicationFor === page.url) continue;
    if (!safeHttpsUrl(page.applicationFor)) continue;
    const list = applicationPagesFor.get(page.applicationFor) ?? [];
    if (list.length < 3) list.push(page);
    applicationPagesFor.set(page.applicationFor, list);
  }
  const documentPagesFor = new Map<string, PortalSiteScanPage[]>();
  for (const page of input.pages) {
    if (!page.documentFor || page.documentFor === page.url) continue;
    if (!safeHttpsUrl(page.documentFor)) continue;
    const list = documentPagesFor.get(page.documentFor) ?? [];
    if (list.length < 6) list.push(page);
    documentPagesFor.set(page.documentFor, list);
  }
  const documentLinkPages = new Set<string>();
  for (const page of input.pages) {
    if (page.documentFor) continue;
    for (const link of page.documentLinks ?? []) {
      const linkUrl = safeHttpsUrl(link.url);
      if (linkUrl && linkUrl !== page.url) documentLinkPages.add(linkUrl);
    }
  }

  for (const page of input.pages) {
    const rawTitle = pageGrantTitle(page);
    const titleLabel = rawTitle || "Untitled page";
    const pageUrl = page.url;
    const skip = (reason: string) => {
      skipped.push({ title: titleLabel, url: pageUrl, reason });
    };

    if (!safeHttpsUrl(pageUrl)) {
      skip("The page link is not a public https link.");
      continue;
    }
    if (isJunkListingUrl(pageUrl)) {
      skip("This is a sign-in, legal or help page.");
      continue;
    }
    if (page.applicationFor) {
      skip("This is an application form page, not a grant page.");
      continue;
    }
    if (page.documentFor) {
      skip("This is an official rules or guidelines file, not a separate grant page.");
      continue;
    }
    if (documentLinkPages.has(pageUrl)) {
      skip(
        "This page is linked as an official rules or guidelines document, not a separate grant page.",
      );
      continue;
    }
    if (!rawTitle || rawTitle.length < 5) {
      skip("No grant title was found on the page.");
      continue;
    }
    if (isJunkListingTitle(rawTitle)) {
      skip("The page title is a navigation or article title.");
      continue;
    }
    if (pageLooksLikeListing(rawTitle)) {
      skip("This is a grant list page, not one grant.");
      continue;
    }
    if (pageLooksLikeApplicationOnly(rawTitle)) {
      skip("This is an application page, not a grant page.");
      continue;
    }
    if (seenUrls.has(pageUrl)) {
      skip("The same page was already read in this scan.");
      continue;
    }
    seenUrls.add(pageUrl);

    const baseFunder = pageFunder(page);
    if (!baseFunder || isJunkListingFunder(baseFunder)) {
      skip("No funder name was found for this grant.");
      continue;
    }
    const title = clean(rawTitle, 160);
    const description = pageDescription(page);
    const pageHead = [page.title, page.heading, page.description].filter(Boolean).join("\n");
    const applications = applicationPagesFor.get(pageUrl) ?? [];
    const documents = documentPagesFor.get(pageUrl) ?? [];
    const documentLinks = [
      ...(page.documentLinks ?? []),
      ...applications.flatMap((entry) => entry.documentLinks ?? []),
    ]
      .map((link) => ({ url: safeHttpsUrl(link.url) ?? "", text: clean(link.text, 160) }))
      .filter((link) => Boolean(link.url))
      .filter((link, index, list) => list.findIndex((entry) => entry.url === link.url) === index)
      .slice(0, 6);
    const readDocumentUrls = new Set(documents.map((entry) => safeHttpsUrl(entry.url) ?? ""));
    // Official rules files govern over the summary page when both state a rule.
    const documentRuleText = documents
      .map((entry) => entry.text)
      .filter(Boolean)
      .join("\n\n");
    const ruleText = [documentRuleText, page.text].filter(Boolean).join("\n\n");
    const funderIdentity = resolveFunderIdentity({
      name: baseFunder,
      text: ruleText,
      pageUrl,
      siteName: page.siteName,
    });
    const funder = funderIdentity?.name || baseFunder;
    const documentAmount = documentRuleText
      ? parseAmountFromText(mainPageText(documentRuleText))
      : null;
    const amount =
      parseAmountFromText(pageHead) ??
      documentAmount ??
      parseAmountFromText(mainPageText(ruleText));
    if (!amount || amount.max < 100) {
      skip("No usable award amount was found on the page.");
      continue;
    }
    if (requiresEntryFee(ruleText)) {
      skip("The page mentions an application fee.");
      continue;
    }
    const ruleWindow = findOpenWindow(ruleText, now);
    const documentWindow = documentRuleText ? findOpenWindow(documentRuleText, now) : null;
    const documentHasWindow = Boolean(
      documentWindow &&
      (documentWindow.closeDate ||
        documentWindow.isRolling ||
        documentWindow.closed ||
        documentWindow.explicitOpen),
    );
    const window = documentHasWindow && documentWindow ? documentWindow : ruleWindow;
    if (window.closed) {
      skip("The page says this grant is closed.");
      continue;
    }
    const closeLocalDay = deadlineLocalDate(window.deadlineDetail, now);
    if (
      window.closeDate &&
      (window.closeDate < (closeLocalDay ?? checkedOn) ||
        deadlineInstantPassed(window.closeDate, window.deadlineDetail, now))
    ) {
      skip("The grant deadline has passed.");
      continue;
    }
    if (window.openDate && window.openDate > checkedOn) {
      skip("The application window has not opened yet.");
      continue;
    }
    const hasOpenWindow = Boolean(window.closeDate || window.isRolling || window.explicitOpen);
    if (!hasOpenWindow) {
      skip("The page does not clearly say this grant is open or rolling.");
      continue;
    }
    const eligibility = findEligibility(ruleText);
    if (!eligibility.eligible) {
      skip(eligibility.reason);
      continue;
    }
    const geography = findGeography(ruleText);
    if (
      geography.level === "local" &&
      geography.cities.length === 0 &&
      geography.counties.length === 0
    ) {
      skip("The page limits this grant to a local area and does not name the city or county.");
      continue;
    }
    const demographicSetAsides = findDemographicSetAsides(ruleText);
    const sizeLimit = findSizeLimit(ruleText);
    const hardLimits = extractHardEligibilityLimits(ruleText);
    const limitLabels = hardLimitLabels(hardLimits);
    const kind = findFunderKind(page, funder, funderIdentity?.sponsorType);
    const questions = collectQuestions(page, pageUrl, privateTerms, [
      ...applications,
      ...documents,
    ]);
    const applicationPage = applications.find((entry) => Boolean(safeHttpsUrl(entry.url)));
    const applicationPageUrl = applicationPage ? (safeHttpsUrl(applicationPage.url) ?? "") : "";
    const applicationReadFrom =
      applicationPage?.applicationSource === "public" ? "the public form" : "this page";
    const externalApplyUrl =
      (page.applyLinks ?? []).map((link) => safeHttpsUrl(link)).find(Boolean) ?? "";
    const applyUrl = applicationPageUrl || externalApplyUrl || pageUrl;

    const deadlineDetail = window.deadlineDetail;
    const deadlineTime = deadlineTimeText(deadlineDetail);
    const cadenceWords: Record<DeadlineCadence, string> = {
      annual: "annually",
      quarterly: "quarterly",
      monthly: "monthly",
      weekly: "weekly",
    };
    const deadlineText =
      window.closeDate ??
      (window.isRolling
        ? "Rolling"
        : deadlineDetail.cadence
          ? `Repeats ${cadenceWords[deadlineDetail.cadence]}`
          : "Check current cycle");
    const repeatStored = deadlineDetail.cadence
      ? `Deadline repeats ${cadenceWords[deadlineDetail.cadence]}${deadlineDetail.repeatRule ? ` (${deadlineDetail.repeatRule})` : ""}.`
      : "";
    const storedDeadlineDetail = hasDeadlineDetail(deadlineDetail)
      ? storableDeadlineDetail(deadlineDetail)
      : null;
    const localPlaces = [...geography.cities, ...geography.counties];
    const localPlaceText = [...localPlaces, ...geography.states].filter(Boolean).join(", ");
    const locationNote =
      geography.states.includes("ALL") && geography.stated
        ? "Location: open to applicants in the United States."
        : geography.level === "local" && localPlaces.length
          ? `Location: open to applicants in ${localPlaceText}.`
          : geography.stated
            ? `Location: open to applicants in ${geography.states.join(", ")}.`
            : "Location: the page did not state a location limit. Confirm before you apply.";
    const awardText = amountLabel(amount.min, amount.max);
    const cost = costShareObligation(
      step2ListingFromGrant({
        id: "portal-scan-check",
        title,
        summaryText: `${description} ${ruleText}`,
        prerequisites: [eligibility.quote, deadlineText],
        status: "open",
        openDate: window.openDate ?? "",
        closeDate: window.closeDate ?? "",
        isRolling: window.isRolling,
        directoryOnly: false,
        awardFloor: amount.min || null,
        awardCeiling: amount.max,
        grantTier: kind.grantTier,
        funderName: funder,
      }),
    );
    const awardOdds = extractAwardOdds(
      [title, description, awardText, page.text.slice(0, PORTAL_SITE_SCAN_MAX_TEXT)]
        .filter(Boolean)
        .join("\n"),
    );
    const prerequisites = [
      ...(funderIdentity ? [`Funder identity: ${funderIdentityText(funderIdentity)}.`] : []),
      `Award: ${awardText}.`,
      window.closeDate
        ? `Deadline: ${window.closeDate}.`
        : window.isRolling
          ? "Deadline: rolling applications."
          : "Deadline: the page did not state a closing date.",
      ...(deadlineTime ? [`Deadline time: ${deadlineTime}.`] : []),
      ...(repeatStored ? [repeatStored] : []),
      locationNote,
      `Eligibility: "${eligibility.quote}"`,
      ...(awardOdds.awardCount !== undefined ? [`Awards listed: ${awardOdds.awardCount}.`] : []),
      ...(awardOdds.applicantCount !== undefined
        ? [`Applicants reported: ${awardOdds.applicantCount}.`]
        : []),
      ...limitLabels.map((label) => `Eligibility limit: ${label}.`),
      ...(sizeLimit && !eligibility.quote.toLowerCase().includes(sizeLimit.toLowerCase())
        ? [`Size limit: "${sizeLimit}"`]
        : []),
      ...(cost.required ? [`Cost share: ${cost.label.replace(/\.$/u, "")}.`] : []),
      ...(applicationPageUrl
        ? [`Application page: ${applicationPageUrl} (questions read from ${applicationReadFrom}).`]
        : []),
      ...(externalApplyUrl && !applicationPageUrl
        ? [
            portalSiteMatches(pageUrl, externalApplyUrl)
              ? `Application link: ${externalApplyUrl} (AutoGrant did not read this form).`
              : `Application link: ${externalApplyUrl} (another website; AutoGrant did not open it).`,
          ]
        : []),
      ...(!applicationPageUrl && !externalApplyUrl && page.applyControl
        ? [
            `Application start: the page has a "${clean(page.applyControl, 80)}" button. AutoGrant did not click it.`,
          ]
        : []),
      ...documentLinks.map((link) => {
        const label = link.text ? ` "${link.text}"` : "";
        return readDocumentUrls.has(link.url)
          ? `Official document: ${link.url}${label} (AutoGrant read this file).`
          : `Document link: ${link.url}${label} (AutoGrant did not read this file; open it yourself).`;
      }),
      `Read from ${pageUrl} on ${checkedOn}. Confirm the cycle and rules on the funder page before applying.`,
    ].filter(Boolean);
    const summary = [
      `Live page checked ${checkedOn}:`,
      ensureSentence(description),
      `Award: ${awardText}.`,
      window.closeDate
        ? `Deadline: ${window.closeDate}.`
        : window.isRolling
          ? "Deadline: rolling applications."
          : "Deadline: the page did not state a closing date.",
      ...(deadlineTime || repeatStored
        ? [
            [deadlineTime ? `Deadline time: ${deadlineTime}.` : "", repeatStored]
              .filter(Boolean)
              .join(" "),
          ]
        : []),
      `Eligibility: ${eligibility.quote}`,
      locationNote,
      "Confirm the current cycle and rules on the funder page before applying.",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 1_900);

    const id = scanGrantId(pageUrl);
    const listingKey = `${normalizeKey(title)}|${normalizeKey(funder)}`;
    if (seenIds.has(id) || seenListings.has(listingKey)) {
      skip("Another page in this scan already covered this grant.");
      continue;
    }

    const row: Record<string, unknown> = {
      id,
      title,
      funder,
      funder_name: funder,
      funder_type: kind.funderType,
      pool_tier: kind.poolTier,
      grant_tier: kind.grantTier,
      amount_min: amount.min,
      amount_max: amount.max,
      award_floor: amount.min,
      award_ceiling: amount.max,
      min_months_in_business: hardLimits.minMonthsInBusiness ?? null,
      status: "open",
      deadline: deadlineText,
      open_date: window.openDate,
      close_date: window.closeDate,
      is_rolling: window.isRolling,
      cost_sharing_required:
        cost.status === "required" ? true : cost.status === "not_required" ? false : null,
      cost_sharing_percentage: cost.percentage,
      eligible_entity_types: ["for_profit"],
      eligible_states: geography.states,
      states: geography.states,
      stage_tags: hardLimits.stageTags ?? [...DEFAULT_STAGE_TAGS],
      demographic_tags: demographicSetAsides,
      demographic_set_asides: demographicSetAsides,
      requires_strict_demographic: demographicSetAsides.length > 0,
      geographic_restriction: geography.restriction,
      geographic_scope: {
        ...(geography.level === "national"
          ? { level: "national", allowedStates: ["ALL"] }
          : geography.level === "local"
            ? {
                level: "local_county",
                ...(geography.states.length ? { allowedStates: geography.states } : {}),
                ...(geography.cities.length ? { allowedCities: geography.cities } : {}),
                ...(geography.counties.length ? { allowedCounties: geography.counties } : {}),
              }
            : { level: "state_specific", allowedStates: geography.states }),
        // The table has no columns for these limits; the existing JSON scope
        // carries the structured fields so preview and feed readers use them.
        ...(hasHardLimits(hardLimits) ? { eligibilityLimits: hardLimits } : {}),
        ...(awardOdds.awardCount !== undefined || awardOdds.applicantCount !== undefined
          ? {
              competition: {
                ...(awardOdds.awardCount !== undefined ? { awardCount: awardOdds.awardCount } : {}),
                ...(awardOdds.applicantCount !== undefined
                  ? { applicantCount: awardOdds.applicantCount }
                  : {}),
              },
            }
          : {}),
        ...(storedDeadlineDetail ? { deadlineDetail: storedDeadlineDetail } : {}),
        ...(funderIdentity ? { funderIdentity: storableFunderIdentity(funderIdentity) } : {}),
      },
      application_method: "online_portal",
      direct_apply_url: applyUrl,
      official_application_url: applyUrl,
      portal_url: pageUrl,
      source_solicitation_url: pageUrl,
      is_free_to_apply: true,
      directory_only: false,
      summary_text: summary,
      prerequisites,
      required_documents: questions.requiredDocuments,
      extracted_prompts: questions.prompts,
      rubric_criteria: questions.criteria,
      extraction_status: "portal_scan",
      source_system: PORTAL_SITE_SCAN_SOURCE_SYSTEM,
      source_external_id: pageUrl.slice(0, 600),
      last_synced_at: nowIso,
      updated_at: nowIso,
    };

    const mapped = mapSiteGrantToUnified(row as unknown as SiteGrantRow);
    if (!isNonDilutiveGrant(mapped)) {
      skip("The page reads as a loan, equity or other repayable program.");
      continue;
    }
    if (!isDraftableGrant(mapped) || !isActionableGrant(mapped, true)) {
      skip("The listing did not pass AutoGrant's open, draftable, free-to-enter feed rules.");
      continue;
    }

    if (removedIds.has(id)) {
      skip("This grant was removed from the directory on purpose and cannot be added back.");
      continue;
    }
    seenIds.add(id);
    seenListings.add(listingKey);
    rows.push(row);
    admitted.push({
      id,
      title,
      funder,
      amountText: awardText,
      deadline: deadlineText,
      url: pageUrl,
      eligibilityQuote: eligibility.quote,
    });
  }

  return { rows, admitted, skipped };
}
