/**
 * Portal login reader helpers.
 *
 * Some grant portals hide their application forms behind an account. The
 * founder can save their own portal login once, encrypted on the server, and
 * AutoGrant can then open the portal in a remote browser. The browser signs in
 * with that saved login, reads the visible form, and leaves. It never stores
 * cookies, never returns the password, clears newsletter and marketing opt-in
 * boxes before sign-in, and stops when a portal asks for a CAPTCHA, a one-time
 * code or a redirect to a different sign-in site.
 *
 * This module is pure so the rules, URL checks and script text can be tested
 * without a browser or a network call.
 */

import {
  PAGE_SNAPSHOT_MARKER,
  parsePageSnapshot,
  type PageSnapshot,
} from "@/lib/grants/page-snapshot";
import { PORTAL_SIGNIN_EVALUATE_SOURCE } from "@/lib/grants/portal-signin-script";
import {
  sanitizePortalScanResume,
  type PortalSiteScanResume,
} from "@/lib/grants/portal-scan-coverage";

export const PORTAL_CONNECTIONS_METADATA_KEY = "portal_connections_v1";
export const PORTAL_CONNECTION_LIMIT = 20;
export const PORTAL_SCRIPT_TIMEOUT_MS = 45_000;
export const PORTAL_RUN_COOLDOWN_MS = 15_000;
/** Wait before retrying a scan that stopped with a temporary error. */
export const PORTAL_SCAN_ERROR_RETRY_MS = 60 * 60 * 1000;

export type PortalScanCadence = "off" | "weekly" | "monthly";
export type PortalScanRunStatus = "ok" | "needs_user" | "error" | "not_configured";

/** Read a stored cadence. Unknown values stay off. */
export function parsePortalScanCadence(value: unknown): PortalScanCadence {
  return value === "weekly" || value === "monthly" ? value : "off";
}

/**
 * Next scheduled scan time, or undefined when automatic scans are off.
 * A temporary or missing-config error retries in one hour; a run that needs
 * the owner (CAPTCHA, code, bad login) waits the full weekly or monthly interval.
 */
export function portalScanNextAt(
  cadence: PortalScanCadence | undefined,
  lastScanAt: string | undefined,
  now: Date = new Date(),
  lastScanStatus?: PortalScanRunStatus,
  continuationPending = false,
): string | undefined {
  if (cadence !== "weekly" && cadence !== "monthly") return undefined;
  // A saved queue of unread pages runs on the next scheduled tick until the
  // long list is finished, then the normal weekly or monthly interval resumes.
  if (continuationPending && lastScanStatus === "ok") return now.toISOString();
  const last = lastScanAt ? new Date(lastScanAt) : null;
  if (!last || Number.isNaN(last.getTime())) return now.toISOString();
  if (lastScanStatus === "error" || lastScanStatus === "not_configured") {
    return new Date(last.getTime() + PORTAL_SCAN_ERROR_RETRY_MS).toISOString();
  }
  if (cadence === "weekly") return new Date(last.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const targetMonth = last.getUTCMonth() + 1;
  const targetYear = last.getUTCFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(
      targetYear,
      month,
      Math.min(last.getUTCDate(), lastDay),
      last.getUTCHours(),
      last.getUTCMinutes(),
      last.getUTCSeconds(),
      last.getUTCMilliseconds(),
    ),
  ).toISOString();
}

/** True when an enabled connection has never run or reached its next scan time. */
export function portalScanIsDue(
  record: {
    scanCadence?: PortalScanCadence | undefined;
    lastScanAt?: string | undefined;
    lastScanStatus?: PortalScanRunStatus | undefined;
    scanResume?: PortalSiteScanResume | undefined;
  },
  now: Date = new Date(),
): boolean {
  const next = portalScanNextAt(
    record.scanCadence,
    record.lastScanAt,
    now,
    record.lastScanStatus,
    Boolean(record.scanResume?.queue.length),
  );
  if (!next) return false;
  return now.getTime() >= new Date(next).getTime();
}

const BLOCKED_HOST =
  /^(?:localhost|.*\.localhost|.*\.local|.*\.internal|.*\.test|0\.0\.0\.0|127\..*|10\..*|192\.168\..*|169\.254\..*|172\.(?:1[6-9]|2\d|3[01])\..*)$/iu;

function isPrivateIpv6(hostname: string): boolean {
  return (
    /^f[cd][0-9a-f]{0,2}:/iu.test(hostname) ||
    /^fe[89ab][0-9a-f]?:/iu.test(hostname) ||
    /^::/u.test(hostname)
  );
}

function isPublicHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  return !BLOCKED_HOST.test(host) && !isPrivateIpv6(host);
}

/** Accept only a public HTTPS portal link with no built-in login details. */
export function portalHttpsUrl(value: string, label = "portal link"): URL {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`Enter a full https:// link for the ${label}.`);
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  if (url.protocol !== "https:" || url.username || url.password || !isPublicHostname(hostname)) {
    throw new Error(`Enter a public https:// link for the ${label}.`);
  }
  url.hash = "";
  return url;
}

/** Lowercase host without the leading www. */
export function portalHost(value: string): string {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    return "";
  }
}

/** True when two portal addresses belong to the same site family. */
export function portalSiteMatches(firstUrl: string, secondUrl: string): boolean {
  const first = portalHost(firstUrl);
  const second = portalHost(secondUrl);
  if (!first || !second) return false;
  return first === second || first.endsWith(`.${second}`) || second.endsWith(`.${first}`);
}

/** Saved grant list link wins over the older encrypted copy. */
export function portalScanStartUrl(
  recordScanUrl: string | undefined,
  secretScanUrl: string | undefined,
): string | undefined {
  const value = recordScanUrl?.trim() || secretScanUrl?.trim();
  return value || undefined;
}

/** A short hint for the saved login list. It never shows the full password. */
export function maskPortalUsername(username: string): string {
  const trimmed = username.trim();
  const at = trimmed.indexOf("@");
  if (at > 0) {
    const name = trimmed.slice(0, at);
    const domain = trimmed.slice(at + 1);
    const lead = name.slice(0, Math.min(2, name.length));
    return `${lead}${name.length > 2 ? "…" : ""}@${domain}`;
  }
  if (trimmed.length <= 2) return "…";
  return `${trimmed.slice(0, 1)}…${trimmed.slice(-1)}`;
}

export type PortalLoginSummary = {
  id: string;
  loginUrl: string;
  applicationUrl?: string;
  scanUrl?: string;
  scanCadence: PortalScanCadence;
  scanNextAt?: string;
  lastScanAt?: string;
  lastScanStatus?: PortalScanRunStatus;
  lastScanMessage?: string;
  lastScanSaved?: number;
  scanHasResume?: boolean;
  hostLabel: string;
  usernameHint: string;
  updatedAt: string;
  lastUsedAt?: string;
};

export type PortalConnectionRecord = {
  id: string;
  loginUrl: string;
  applicationUrl?: string;
  scanUrl?: string;
  scanCadence?: "weekly" | "monthly";
  lastScanAt?: string;
  lastScanStatus?: PortalScanRunStatus;
  lastScanMessage?: string;
  lastScanSaved?: number;
  /** Unread page links saved for the next scan of a cut-off long list. */
  scanResume?: PortalSiteScanResume;
  usernameHint: string;
  /** Base64 of the 12-byte IV followed by the AES-GCM ciphertext. */
  credential: string;
  updatedAt: string;
  lastUsedAt?: string;
  /** Last browser run start in milliseconds, used for the short cooldown. */
  lastRunAt?: number;
};

export type PortalLoginSecret = {
  loginUrl: string;
  applicationUrl?: string;
  scanUrl?: string;
  username: string;
  password: string;
};

export type PortalBrowserRunnerResult =
  | { status: "ok"; snapshot: PageSnapshot; message: string }
  | { status: "needs_user" | "error" | "not_configured"; message: string; pageUrl?: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function safeIsoDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Read the saved connection list from account metadata. Bad rows are dropped. */
export function parsePortalConnectionRecords(value: unknown): PortalConnectionRecord[] {
  if (!Array.isArray(value)) return [];
  const records: PortalConnectionRecord[] = [];
  for (const item of value) {
    const row = asRecord(item);
    if (!row) continue;
    const id = typeof row["id"] === "string" ? row["id"].trim() : "";
    const loginUrl = safeHttpUrl(row["loginUrl"]);
    const credential = typeof row["credential"] === "string" ? row["credential"].trim() : "";
    if (!id || !loginUrl || !credential) continue;
    const applicationUrl = safeHttpUrl(row["applicationUrl"]);
    const scanUrl = safeHttpUrl(row["scanUrl"]);
    const scanCadence =
      row["scanCadence"] === "weekly" || row["scanCadence"] === "monthly"
        ? row["scanCadence"]
        : undefined;
    const lastScanAt = safeIsoDate(row["lastScanAt"]);
    const lastScanStatusRaw = row["lastScanStatus"];
    const lastScanStatus =
      lastScanStatusRaw === "ok" ||
      lastScanStatusRaw === "needs_user" ||
      lastScanStatusRaw === "error" ||
      lastScanStatusRaw === "not_configured"
        ? lastScanStatusRaw
        : undefined;
    const lastScanMessage =
      typeof row["lastScanMessage"] === "string" && row["lastScanMessage"].trim()
        ? row["lastScanMessage"].trim().slice(0, 300)
        : undefined;
    const lastScanSavedRaw = Number(row["lastScanSaved"]);
    const lastScanSaved =
      Number.isFinite(lastScanSavedRaw) && lastScanSavedRaw >= 0
        ? Math.floor(lastScanSavedRaw)
        : undefined;
    const usernameHint =
      typeof row["usernameHint"] === "string" ? row["usernameHint"].slice(0, 120) : "";
    const updatedAt =
      typeof row["updatedAt"] === "string" && row["updatedAt"].trim()
        ? row["updatedAt"]
        : new Date(0).toISOString();
    const lastUsedAt =
      typeof row["lastUsedAt"] === "string" && row["lastUsedAt"].trim()
        ? row["lastUsedAt"]
        : undefined;
    const lastRunAt =
      typeof row["lastRunAt"] === "number" && Number.isFinite(row["lastRunAt"])
        ? row["lastRunAt"]
        : undefined;
    const scanResume = sanitizePortalScanResume(row["scanResume"], (value) => {
      const url = safeHttpUrl(value);
      return url && /^https:/iu.test(url) && portalSiteMatches(loginUrl, url) ? url : "";
    });
    records.push({
      id,
      loginUrl,
      ...(applicationUrl ? { applicationUrl } : {}),
      ...(scanUrl ? { scanUrl } : {}),
      ...(scanCadence ? { scanCadence } : {}),
      ...(lastScanAt ? { lastScanAt } : {}),
      ...(lastScanStatus ? { lastScanStatus } : {}),
      ...(lastScanMessage ? { lastScanMessage } : {}),
      ...(lastScanSaved !== undefined ? { lastScanSaved } : {}),
      ...(scanResume ? { scanResume } : {}),
      usernameHint,
      credential,
      updatedAt,
      ...(lastUsedAt ? { lastUsedAt } : {}),
      ...(lastRunAt !== undefined ? { lastRunAt } : {}),
    });
    if (records.length >= PORTAL_CONNECTION_LIMIT) break;
  }
  return records;
}

export function portalConnectionSummary(
  record: PortalConnectionRecord,
  now: Date = new Date(),
): PortalLoginSummary {
  const scanCadence = parsePortalScanCadence(record.scanCadence);
  const scanNextAt = portalScanNextAt(
    scanCadence,
    record.lastScanAt,
    now,
    record.lastScanStatus,
    Boolean(record.scanResume?.queue.length),
  );
  return {
    id: record.id,
    loginUrl: record.loginUrl,
    ...(record.applicationUrl ? { applicationUrl: record.applicationUrl } : {}),
    ...(record.scanUrl ? { scanUrl: record.scanUrl } : {}),
    scanCadence,
    ...(scanNextAt ? { scanNextAt } : {}),
    ...(record.lastScanAt ? { lastScanAt: record.lastScanAt } : {}),
    ...(record.lastScanStatus ? { lastScanStatus: record.lastScanStatus } : {}),
    ...(record.lastScanMessage ? { lastScanMessage: record.lastScanMessage } : {}),
    ...(record.lastScanSaved !== undefined ? { lastScanSaved: record.lastScanSaved } : {}),
    ...(record.scanResume?.queue.length ? { scanHasResume: true } : {}),
    hostLabel: portalHost(record.loginUrl) || "Portal",
    usernameHint: record.usernameHint,
    updatedAt: record.updatedAt,
    ...(record.lastUsedAt ? { lastUsedAt: record.lastUsedAt } : {}),
  };
}

export function portalBrowserSourceNote(snapshot: PageSnapshot): string {
  return `Read in AutoGrant's portal browser with the saved portal login at ${snapshot.url}. These items were not checked against a public notice; confirm the wording in the portal before you submit.`;
}

function scriptSafeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</gu, "\\u003c")
    .replace(/\u2028|\u2029/gu, "");
}

/**
 * Build the function Cloudflare Browser Run executes. It signs in only on the
 * saved login site, reads the page, and returns a JSON snapshot. It never
 * solves a CAPTCHA or a one-time code and never returns the password.
 */
export function buildPortalBrowserScript(input: {
  loginUrl: string;
  applicationUrl?: string | undefined;
  username: string;
  password: string;
}): string {
  const loginUrl = portalHttpsUrl(input.loginUrl, "sign-in link").toString();
  const applicationUrl = input.applicationUrl?.trim()
    ? portalHttpsUrl(input.applicationUrl, "application form link").toString()
    : "";
  if (applicationUrl && !portalSiteMatches(loginUrl, applicationUrl)) {
    throw new Error("Enter an application form link on the same website as the sign-in page.");
  }
  const cfg = scriptSafeJson({
    loginUrl,
    loginHost: portalHost(loginUrl),
    applicationUrl,
    username: input.username,
    password: input.password,
  });
  return `async ({ page }) => {
  const cfg = ${cfg};
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const result = (status, message, extra) => Object.assign({ status, message }, extra || {});
  const siteMatches = (a, b) => {
    const first = String(a || "").toLowerCase().replace(/^www\\./, "");
    const second = String(b || "").toLowerCase().replace(/^www\\./, "");
    if (!first || !second) return false;
    return first === second || first.endsWith("." + second) || second.endsWith("." + first);
  };
  const hostOf = (value) => {
    try {
      return new URL(String(value || "")).hostname;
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
  const takeSnapshot = () => page.evaluate(() => {
    const clean = (v) => String(v || "").replace(/\\s+/g, " ").trim();
    const textOf = (el) => (el ? clean(el.innerText || el.textContent) : "");
    const byIdsNode = (node) => (node ? textOf(node) : "");
    const byIds = (el, attr) =>
      String(el.getAttribute(attr) || "")
        .split(/\\s+/)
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
    const nodes = document.querySelectorAll("textarea, [contenteditable='true'], [role='textbox']");
    for (let i = 0; i < nodes.length && fields.length < 120; i += 1) {
      const el = nodes[i];
      if (el.tagName === "INPUT" && el.type === "hidden") continue;
      const info = labelFor(el);
      const lowerLabel = info.label.toLowerCase();
      if (info.label.length < 3 || skipStart.some((word) => lowerLabel.startsWith(word))) continue;
      const max = Number(el.getAttribute("maxlength") || 0);
      fields.push({
        label: info.label,
        help: info.help,
        required: !!(el.required || el.getAttribute("aria-required") === "true"),
        maxLength: max > 0 ? max : 0,
      });
    }
    return {
      url: location.href,
      title: clean(document.title).slice(0, 300),
      text: String((document.body && document.body.innerText) || "")
        .replace(/\\n{3,}/g, "\\n\\n")
        .trim()
        .slice(0, 30000),
      fields: fields,
    };
  });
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
    if (!siteMatches(hostOf(state.url), cfg.loginHost)) {
      return result(
        "needs_user",
        "The portal opened another website. AutoGrant stopped and did not read it.",
        { pageUrl: state.url },
      );
    }
    if (cfg.applicationUrl) {
      if (!siteMatches(hostOf(cfg.applicationUrl), cfg.loginHost)) {
        return result(
          "needs_user",
          "The application form link is on another website. AutoGrant did not open it with your saved login.",
          { pageUrl: cfg.applicationUrl },
        );
      }
      await page.goto(cfg.applicationUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => null);
      await wait(800);
      state = await visibleState();
      if (state.hasCaptcha || state.hasMfa) {
        return result(
          "needs_user",
          "This portal asks for a human check or code on the application page. Finish that step yourself in the portal.",
          { pageUrl: state.url },
        );
      }
      if (state.hasPassword) {
        return result(
          "needs_user",
          "The portal sent AutoGrant back to a sign-in page. Check the saved login and the application link.",
          { pageUrl: state.url },
        );
      }
      if (!siteMatches(hostOf(state.url), cfg.loginHost)) {
        return result(
          "needs_user",
          "The portal opened another website. AutoGrant stopped and did not read it.",
          { pageUrl: state.url },
        );
      }
    }
    const snapshot = await takeSnapshot();
    return result("ok", "Read the page with your saved portal login.", {
      snapshot: snapshot,
      pageUrl: snapshot.url,
    });
  } catch (error) {
    const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
    return result(
      "error",
      name === "TimeoutError"
        ? "The portal took too long to answer. Try again in a minute."
        : "AutoGrant could not finish reading this portal. Check the sign-in link and try again.",
      { pageUrl: page.url() },
    );
  }
}`;
}

/** Validate one raw Browser Run result. Returns null for an unexpected shape. */
export function parsePortalBrowserResult(value: unknown): PortalBrowserRunnerResult | null {
  const record = asRecord(value);
  if (!record) return null;
  const status = record["status"];
  const message =
    typeof record["message"] === "string" && record["message"].trim()
      ? record["message"].trim().slice(0, 500)
      : "";
  const pageUrl = safeHttpUrl(record["pageUrl"]);
  if (status === "ok") {
    const snapshot = parsePageSnapshot(
      `${PAGE_SNAPSHOT_MARKER}\n${JSON.stringify(record["snapshot"] ?? null)}`,
    );
    if (!snapshot) return null;
    return {
      status: "ok",
      snapshot,
      message: message || "Read the page with your saved portal login.",
    };
  }
  if (status === "needs_user" || status === "error" || status === "not_configured") {
    return {
      status,
      message: message || "AutoGrant could not read this portal right now.",
      ...(pageUrl ? { pageUrl } : {}),
    };
  }
  return null;
}

/** True when the saved login links share no site with the connection. */
export function portalLinksAreUnrelated(firstUrl: string, secondUrl: string): boolean {
  return !portalSiteMatches(firstUrl, secondUrl);
}
