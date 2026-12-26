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

type AnalyticsClient = typeof import("./analytics.functions");
let client: Promise<AnalyticsClient> | null = null;

/** Loaded on first use or on the first pointer press, never by a page that does not track. */
function analyticsClient(): Promise<AnalyticsClient> {
  client ??= import("./analytics.functions");
  return client;
}

const queue: AnalyticsEventInput[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * Send every queued event now. A click that opens a new page can unload this
 * page before a timer runs, so clicks are sent as soon as the click handlers end.
 */
function flush(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  while (queue.length) {
    const batch = queue.splice(0, 25);
    void analyticsClient()
      .then(({ recordAnalytics }) =>
        recordAnalytics({ data: { events: batch, sessionId: batch[0]?.sessionId } }),
      )
      .catch(() => {
        // Tracking must never surface an error to the applicant.
      });
  }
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
  if (window.location.pathname.startsWith("/admin")) return;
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
  closePageTime();
  trackEvent("page_view", { type: "pageview", properties: { path } });
}

/**
 * What a click was on, from the element the visitor hit. Only a real control
 * counts: a link, button, summary or ARIA control. No input value, no typed
 * text and no page URL with query words are sent.
 */
export type ClickInfo = {
  label: string;
  tag: string;
  kind: string;
  target: string;
  area: string;
};

const CLICK_SELECTOR = [
  "a",
  "button",
  "summary",
  'input[type="checkbox"]',
  'input[type="radio"]',
  'input[type="file"]',
  "select",
  '[role="button"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="link"]',
  '[role="switch"]',
  '[role="combobox"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
].join(", ");

function cleanLabel(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/gu, " ").trim().slice(0, 80);
}

/**
 * The readable name of a clicked control. It never reads a value or typed
 * text: only labels, names and image alt text.
 */
function labelFor(el: HTMLElement): string {
  const explicit = cleanLabel(
    el.getAttribute("data-track") || el.getAttribute("aria-label") || el.getAttribute("title"),
  );
  if (explicit) return explicit;
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
    const labels = el.labels ? Array.from(el.labels) : [];
    const fromLabel = cleanLabel(labels.map((label) => label.textContent).join(" "));
    return fromLabel || cleanLabel(el.getAttribute("name"));
  }
  const text = cleanLabel(el.textContent);
  if (text) return text;
  return cleanLabel(el.querySelector("img[alt]")?.getAttribute("alt"));
}

export function clickInfoFor(target: Element, origin: string): ClickInfo | null {
  const hit = target.closest(CLICK_SELECTOR);
  if (!hit) return null;
  const el = hit as HTMLElement;
  const label = labelFor(el);
  if (!label) return null;
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute("role");
  const kind =
    tag === "a"
      ? "link"
      : tag === "button"
        ? "button"
        : (role ?? (el instanceof HTMLInputElement ? el.type || "input" : tag));
  let destination = "";
  if (tag === "a") {
    try {
      const url = new URL((el as HTMLAnchorElement).href, origin);
      destination = url.origin === new URL(origin).origin ? url.pathname : url.hostname;
    } catch {
      // A malformed link gets no target.
    }
  }
  const section = el.closest("section[aria-label], [data-track-area]");
  let area = section?.getAttribute("data-track-area") ?? section?.getAttribute("aria-label") ?? "";
  if (!area) {
    const heading = el.closest("section")?.querySelector("h1, h2");
    area = cleanLabel(heading?.textContent);
  }
  return { label, tag, kind, target: destination, area: cleanLabel(area) };
}

const CLICK_DEDUPE_MS = 400;
let lastClick = "";
let lastClickAt = 0;

function recordClick(target: EventTarget | null): void {
  if (!browser() || !(target instanceof Element) || testRun()) return;
  if (window.location.pathname.startsWith("/admin")) return;
  const info = clickInfoFor(target, window.location.origin);
  if (!info) return;
  const key = `${info.label}|${info.kind}|${info.target}|${window.location.pathname}`;
  const now = Date.now();
  if (key === lastClick && now - lastClickAt < CLICK_DEDUPE_MS) return;
  lastClick = key;
  lastClickAt = now;
  trackEvent("ui_click", {
    properties: {
      label: info.label,
      tag: info.tag,
      kind: info.kind,
      page: window.location.pathname,
      ...(info.target ? { target: info.target } : {}),
      ...(info.area ? { area: info.area } : {}),
    },
  });
}

/**
 * Time on page, in whole visible seconds. A heartbeat every 30 seconds sends
 * the time already spent, and a route change, hidden tab or closed page sends
 * the last part right away. Hidden time is not counted, and no mouse movement
 * or location is read.
 */
const HEARTBEAT_MS = 30_000;
const MAX_SECONDS_PER_EVENT = 300;
let visibleMs = 0;
let tickAt = 0;
let timePath = "";
let wasVisible = true;
let timeStarted = false;

function skipTime(): boolean {
  return !browser() || !timeStarted || testRun() || window.location.pathname.startsWith("/admin");
}

function pageOf(fullPath: string): string {
  const bare = fullPath.split("?")[0] ?? "";
  return bare || "/";
}

function startTick(): void {
  if (!browser()) return;
  tickAt = performance.now();
  timePath = window.location.pathname + window.location.search;
  wasVisible = document.visibilityState === "visible";
  timeStarted = true;
}

/**
 * Add the time since the last tick when the page was visible. The visibility
 * state has already changed when the event fires, so the previous state is
 * kept: the seconds just before a tab is hidden still count.
 */
function addVisibleTime(): void {
  if (!browser() || !timeStarted) return;
  const now = performance.now();
  const currentPath = window.location.pathname + window.location.search;
  const nowVisible = document.visibilityState === "visible";
  const delta = Math.max(0, now - tickAt);
  tickAt = now;
  if (wasVisible) visibleMs += Math.min(delta, 60_000);
  wasVisible = nowVisible;
  if (skipTime()) {
    visibleMs = 0;
    timePath = currentPath;
    return;
  }
  if (currentPath !== timePath) {
    // The address changed without a pageview (for example only the query).
    // Send the time to the old page before starting the new one.
    flushTime();
    visibleMs = 0;
    timePath = currentPath;
  }
}

function flushTime(): void {
  if (skipTime()) {
    visibleMs = 0;
    return;
  }
  const whole = Math.floor(visibleMs / 1000);
  if (whole < 1) return;
  visibleMs -= whole * 1000;
  const seconds = Math.min(whole, MAX_SECONDS_PER_EVENT);
  if (whole > seconds) visibleMs += (whole - seconds) * 1000;
  trackEvent("time_on_page", { properties: { seconds, page: pageOf(timePath) } });
}

/** Close the time on the current page when the app opens the next page. */
function closePageTime(): void {
  if (!browser() || !timeStarted) return;
  const now = performance.now();
  const delta = Math.max(0, now - tickAt);
  tickAt = now;
  if (wasVisible) visibleMs += Math.min(delta, 60_000);
  wasVisible = document.visibilityState === "visible";
  flushTime();
  visibleMs = 0;
  timePath = window.location.pathname + window.location.search;
}

if (browser()) {
  // The listeners below are skipped under the test runner so a test never
  // starts a timer or records synthetic clicks.
  type TrackerWindow = Window & { __autograntTrackerStarted?: boolean };
  const trackerWindow = window as TrackerWindow;
  if (import.meta.env.MODE !== "test" && !trackerWindow.__autograntTrackerStarted) {
    trackerWindow.__autograntTrackerStarted = true;
    document.addEventListener(
      "click",
      (event) => {
        recordClick(event.target);
        // All click handlers for this event run before the microtask. Send then,
        // so handler events join the click in one batch, it still leaves before
        // the page unloads, and a handler that stops bubbling cannot block it.
        queueMicrotask(flush);
      },
      true,
    );
    window.addEventListener(
      "pointerdown",
      () => {
        // Tests and the owner board never send usage, so do not load the client.
        if (testRun() || window.location.pathname.startsWith("/admin")) return;
        void analyticsClient().catch(() => {});
      },
      { capture: true, once: true },
    );
    startTick();
    window.setInterval(() => {
      addVisibleTime();
      flushTime();
    }, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", () => {
      addVisibleTime();
      if (document.visibilityState === "hidden") {
        flushTime();
        flush();
      }
    });
    window.addEventListener("pagehide", () => {
      addVisibleTime();
      flushTime();
      flush();
    });
  }
}
