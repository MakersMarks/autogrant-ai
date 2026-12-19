import type { AnalyticsEventInput, AnalyticsEventType } from "./events";

/**
 * First-party tracking. A session id lives in sessionStorage, a visitor id
 * lives in localStorage across visits, marketing words are read once from the
 * landing URL, and events leave in small batches. Calls are fire-and-forget:
 * a slow network never blocks a page or a button.
 */

const SESSION_KEY = "autogrant.analytics.session.v1";
const VISITOR_KEY = "autogrant.analytics.visitor.v1";
const UTM_KEY = "autogrant.analytics.utm.v1";
const TEST_KEY = "autogrant.analytics.test.v1";

/** A link opened with test=1 is a browser test, not a visitor. */
export function isTestTrackingUrl(search: string): boolean {
  try {
    return new URLSearchParams(search).get("test") === "1";
  } catch {
    return false;
  }
}

/**
 * True when this tab belongs to a product test. Opening one page with test=1
 * marks the tab, and later pages keep the mark, so a test run never adds a
 * visitor to the owner's numbers.
 */
function testRun(): boolean {
  if (!browser()) return false;
  try {
    if (window.sessionStorage.getItem(TEST_KEY) === "1") return true;
    if (isTestTrackingUrl(window.location.search)) {
      window.sessionStorage.setItem(TEST_KEY, "1");
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

type Utm = {
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
};

function browser(): boolean {
  return typeof window !== "undefined";
}

export function analyticsSessionId(): string {
  if (!browser()) return "";
  try {
    const saved = window.sessionStorage.getItem(SESSION_KEY);
    if (saved && /^[A-Za-z0-9_-]{8,64}$/u.test(saved)) return saved;
    const created = crypto.randomUUID().replace(/-/gu, "");
    window.sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return "";
  }
}

/**
 * The random id of this browser, kept in localStorage so later visits by the
 * same browser share it. It is not derived from the device or its location.
 * Each site origin has its own storage, so the two live sites keep separate ids.
 */
export function analyticsVisitorId(): string {
  if (!browser()) return "";
  try {
    const saved = window.localStorage.getItem(VISITOR_KEY);
    if (saved && /^[A-Za-z0-9_-]{8,64}$/u.test(saved)) return saved;
    const created = crypto.randomUUID().replace(/-/gu, "");
    window.localStorage.setItem(VISITOR_KEY, created);
    return created;
  } catch {
    return "";
  }
}

function readUtm(): Utm {
  if (!browser()) return {};
  try {
    const saved = window.sessionStorage.getItem(UTM_KEY);
    if (saved) return JSON.parse(saved) as Utm;
    const params = new URLSearchParams(window.location.search);
    const utm: Utm = {
      ...(params.get("utm_source") ? { source: params.get("utm_source")!.slice(0, 120) } : {}),
      ...(params.get("utm_medium") ? { medium: params.get("utm_medium")!.slice(0, 120) } : {}),
      ...(params.get("utm_campaign")
        ? { campaign: params.get("utm_campaign")!.slice(0, 160) }
        : {}),
      ...(params.get("utm_term") ? { term: params.get("utm_term")!.slice(0, 160) } : {}),
      ...(params.get("utm_content") ? { content: params.get("utm_content")!.slice(0, 160) } : {}),
    };
    if (Object.keys(utm).length) window.sessionStorage.setItem(UTM_KEY, JSON.stringify(utm));
    return utm;
  } catch {
    return {};
  }
}

export function eventTypeFor(name: string): AnalyticsEventType {
  if (name === "page_view") return "pageview";
  if (name.startsWith("grant_")) return "grant_interaction";
  if (/proposal|draft|application_package|package_export/u.test(name)) return "draft_action";
  return "funnel_step";
}

const queue: AnalyticsEventInput[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function flush(): void {
  if (!queue.length) return;
  const batch = queue.splice(0, 25);
  // Loaded on the first flush, so a page that never tracks never loads the
  // server-function client and the studio does not depend on it to render.
  void import("./analytics.functions")
    .then(({ recordAnalytics }) =>
      recordAnalytics({ data: { events: batch, sessionId: batch[0]?.sessionId } }),
    )
    .catch(() => {
      // Tracking must never surface an error to the applicant.
    });
}

function schedule(): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, 1_200);
}

export function trackEvent(
  name: string,
  options: { type?: AnalyticsEventType; properties?: Record<string, unknown> } = {},
): void {
  if (!browser() || testRun()) return;
  const sessionId = analyticsSessionId();
  if (!sessionId) return;
  const visitorId = analyticsVisitorId();
  const utm = readUtm();
  const properties = {
    ...(options.properties ?? {}),
    device: window.matchMedia("(max-width: 767px)").matches ? "mobile" : "desktop",
  };
  queue.push({
    sessionId,
    ...(visitorId ? { visitorId } : {}),
    eventType: options.type ?? eventTypeFor(name),
    eventName: name,
    path: window.location.pathname + window.location.search,
    ...(document.referrer ? { referrer: document.referrer } : {}),
    ...(utm.source ? { utmSource: utm.source } : {}),
    ...(utm.medium ? { utmMedium: utm.medium } : {}),
    ...(utm.campaign ? { utmCampaign: utm.campaign } : {}),
    ...(utm.term ? { utmTerm: utm.term } : {}),
    ...(utm.content ? { utmContent: utm.content } : {}),
    properties,
  });
  schedule();
}

/** One pageview per path change; the admin dashboard itself is not counted. */
export function trackPageview(path: string): void {
  if (!browser() || path.startsWith("/admin")) return;
  trackEvent("page_view", { type: "pageview", properties: { path } });
}

if (browser()) {
  const leave = () => flush();
  window.addEventListener("pagehide", leave);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
}
