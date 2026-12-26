/**
 * First-party product analytics, computed from rows the app writes itself.
 *
 * Every number a report prints is a count of stored events. Nothing is
 * estimated, modelled or filled from a sample. A report with too little data
 * says so instead of guessing.
 */

import { SITE_URL } from "@/lib/seo";

export type AnalyticsEventType = "pageview" | "funnel_step" | "grant_interaction" | "draft_action";

export type AnalyticsEventInput = {
  sessionId: string;
  /** Random id saved in the browser that survives across visits, when known. */
  visitorId?: string | null;
  userId?: string | null;
  eventType: AnalyticsEventType;
  eventName: string;
  path: string;
  referrer?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmTerm?: string | null;
  utmContent?: string | null;
  properties?: Record<string, string | number | boolean | null>;
};

export type AnalyticsEvent = AnalyticsEventInput & {
  id: string;
  createdAt: string;
};

export type AnalyticsRange = 7 | 30 | 90;

const EVENT_TYPES: readonly AnalyticsEventType[] = [
  "pageview",
  "funnel_step",
  "grant_interaction",
  "draft_action",
];

const SESSION_ID = /^[A-Za-z0-9_-]{8,64}$/u;
const VISITOR_ID = /^[A-Za-z0-9_-]{8,64}$/u;
const MAX_TEXT = 300;
const MAX_PROPERTIES = 16;
const MAX_PROPERTY_KEYS = 240;

function text(value: unknown, limit = MAX_TEXT): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function nullableText(value: unknown, limit = MAX_TEXT): string | null {
  const clean = text(value, limit);
  return clean || null;
}

/** A shallow, JSON-safe property bag. Unknown shapes are dropped, never stored. */
export function cleanProperties(value: unknown): Record<string, string | number | boolean | null> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string | number | boolean | null> = {};
  let keys = 0;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (keys >= MAX_PROPERTIES) break;
    if (!key || key.length > MAX_PROPERTY_KEYS) continue;
    if (typeof raw === "string") {
      out[key] = raw.slice(0, 300);
    } else if (typeof raw === "number" && Number.isFinite(raw)) {
      out[key] = raw;
    } else if (typeof raw === "boolean" || raw === null) {
      out[key] = raw;
    }
    keys += 1;
  }
  return out;
}

/**
 * A browser visitor id, or null. Only an id the tracker could have made is kept;
 * any other value is dropped, never stored.
 */
export function cleanVisitorId(value: unknown): string | null {
  const raw = text(value, 64);
  return VISITOR_ID.test(raw) ? raw : null;
}

/**
 * A stored event, or null. The function accepts untrusted input from a browser
 * and keeps only the fields the table allows.
 */
export function sanitizeEvent(value: unknown): AnalyticsEventInput | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const sessionId = text(input["sessionId"], 64);
  if (!SESSION_ID.test(sessionId)) return null;
  const visitorId = cleanVisitorId(input["visitorId"]);
  const eventType = text(input["eventType"], 32) as AnalyticsEventType;
  if (!EVENT_TYPES.includes(eventType)) return null;
  const eventName = text(input["eventName"], 80);
  if (!eventName) return null;
  const path = text(input["path"], MAX_TEXT) || "/";
  const userId = text(input["userId"], 64);
  return {
    sessionId,
    ...(visitorId ? { visitorId } : {}),
    ...(userId ? { userId } : {}),
    eventType,
    eventName,
    path,
    ...(nullableText(input["referrer"], 500)
      ? { referrer: nullableText(input["referrer"], 500) }
      : {}),
    ...(nullableText(input["utmSource"], 120)
      ? { utmSource: nullableText(input["utmSource"], 120) }
      : {}),
    ...(nullableText(input["utmMedium"], 120)
      ? { utmMedium: nullableText(input["utmMedium"], 120) }
      : {}),
    ...(nullableText(input["utmCampaign"], 160)
      ? { utmCampaign: nullableText(input["utmCampaign"], 160) }
      : {}),
    ...(nullableText(input["utmTerm"], 160)
      ? { utmTerm: nullableText(input["utmTerm"], 160) }
      : {}),
    ...(nullableText(input["utmContent"], 160)
      ? { utmContent: nullableText(input["utmContent"], 160) }
      : {}),
    properties: cleanProperties(input["properties"]),
  };
}

/**
 * Emails that belong to product testing, never to a founder. A test account is
 * left out of every analytics number, so the owner never sees it as a person.
 */
const TEST_EMAIL_PATTERNS = [
  /^qa[._-]/u,
  /^audit/u,
  /^autogrant\./u,
  /^buffy[._-]/u,
  /^live[._-]/u,
  /^iowa[._-]/u,
  /^eunesheah[._-]/u,
  /^founder_audit/u,
  /\.audit\./u,
  /@autogrant\.(ai|org|test)$/u,
  /@autogrant-live\./u,
  /@autogrant-test\./u,
];

export function isTestAccountEmail(email: string | null | undefined): boolean {
  const value = (email ?? "").trim().toLowerCase();
  return Boolean(value) && TEST_EMAIL_PATTERNS.some((pattern) => pattern.test(value));
}

/** True only for an account named as the analytics owner. */
export function isAnalyticsOwner(
  email: string | null | undefined,
  ownerEmail: string | readonly string[] | null | undefined,
): boolean {
  const mine = (email ?? "").trim().toLowerCase();
  if (!mine) return false;
  const list = typeof ownerEmail === "string" ? [ownerEmail] : (ownerEmail ?? []);
  return list.some((value) => value.trim().toLowerCase() === mine);
}

/** Where a visit came from, using only the stored source and referrer. */
export function channelFor(
  utmSource: string | null | undefined,
  referrer: string | null | undefined,
): string {
  const source = (utmSource ?? "").trim().toLowerCase();
  if (source) return source;
  const ref = (referrer ?? "").trim().toLowerCase();
  if (!ref) return "Direct";
  let host = "";
  try {
    host = new URL(ref).hostname.replace(/^www\./u, "");
  } catch {
    host = ref;
  }
  if (/chatgpt|openai|perplexity|claude|copilot|gemini|you\.com/u.test(host)) return "Search / AI";
  if (/google|bing|duckduckgo|yahoo|ecosia|brave/u.test(host)) return "Organic search";
  if (/facebook|instagram|linkedin|tiktok|x\.com|twitter|reddit|pinterest|youtube/u.test(host)) {
    return "Social";
  }
  return host || "Referral";
}

const dayKey = (iso: string) => iso.slice(0, 10);

export type ChannelConversion = {
  channel: string;
  visits: number;
  quizFinishes: number;
  /** Finishes over visits in this channel; null when the channel has no visits. */
  finishRatePct: number | null;
};

/**
 * Visits and quiz finishes for each first-touch channel. The first stored event
 * of a session names the channel, and a session finishes when it fires
 * quiz_finished or smart_match_quiz_completed. Nothing is modelled.
 */
export function channelConversion(events: readonly AnalyticsEvent[]): ChannelConversion[] {
  const firstBySession = new Map<string, AnalyticsEvent>();
  const finished = new Set<string>();
  for (const event of [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (!firstBySession.has(event.sessionId)) firstBySession.set(event.sessionId, event);
    if (event.eventName === "quiz_finished" || event.eventName === "smart_match_quiz_completed") {
      finished.add(event.sessionId);
    }
  }
  const rows = new Map<string, { visits: number; finishes: number }>();
  for (const [sessionId, first] of firstBySession) {
    const channel = channelFor(first.utmSource, first.referrer);
    const row = rows.get(channel) ?? { visits: 0, finishes: 0 };
    row.visits += 1;
    if (finished.has(sessionId)) row.finishes += 1;
    rows.set(channel, row);
  }
  return [...rows.entries()]
    .map(([channel, row]) => ({
      channel,
      visits: row.visits,
      quizFinishes: row.finishes,
      finishRatePct: row.visits > 0 ? Math.round((row.finishes / row.visits) * 1000) / 10 : null,
    }))
    .sort((a, b) => b.visits - a.visits || a.channel.localeCompare(b.channel));
}

/** The real public address of our site (the Cloudflare Worker). */
const REAL_SITE_HOST = "makersmarks-autogrant-ai.jeremiahdaniels95.workers.dev";

/** The Lovable publish of the same app, which is also a live site. */
export const LOVABLE_SITE_HOST = "autograntai.lovable.app";

function bareHost(host: string | null | undefined): string {
  return (host ?? "")
    .trim()
    .toLowerCase()
    .replace(/:\d+$/u, "")
    .replace(/^www\./u, "");
}

/** True for a Lovable editor preview build or a local dev address. */
export function isPreviewHost(host: string | null | undefined): boolean {
  const bare = bareHost(host);
  if (!bare) return false;
  return (
    bare.startsWith("id-preview-") ||
    bare.startsWith("preview--") ||
    bare === "localhost" ||
    bare.endsWith(".lovableproject.com") ||
    bare.endsWith(".lovableproject-dev.com") ||
    bare.endsWith(".lovable.dev") ||
    bare === "lovable.dev" ||
    bare.endsWith(".freebuff.site")
  );
}

/**
 * The public address of our real site, without the protocol. A Lovable copy
 * or a preview build never becomes the site address, so the owner board ties
 * to the Cloudflare Worker even when it is opened on another copy.
 */
export function ourSiteHost(): string {
  try {
    const host = bareHost(new URL(SITE_URL).hostname);
    if (host && !isPreviewHost(host) && !host.endsWith(".lovable.app")) return host;
  } catch {
    // Fall through to the Worker address.
  }
  return REAL_SITE_HOST;
}

/** The row name for visits served by our main live site. */
export const OUR_SITE_LABEL = "Our site (AutoGrant AI)";

/** The row name for visits served by the Lovable publish. */
export const LOVABLE_SITE_LABEL = "Our site · Lovable publish";

/** The label for a Lovable editor preview build, which is not the live site. */
export const PREVIEW_SITE_LABEL = "Lovable preview (not the live site)";

/** Both live addresses of our site: the Cloudflare Worker and the Lovable publish. */
export function ourSiteHosts(): string[] {
  return [...new Set([ourSiteHost(), LOVABLE_SITE_HOST])];
}

/** True for either live address of our site. A preview build is never counted. */
export function isOurSiteHost(host: string | null | undefined): boolean {
  const bare = bareHost(host);
  return Boolean(bare) && (bare === ourSiteHost() || bare === LOVABLE_SITE_HOST);
}

/**
 * The plain name of the site that served a visit, from the stored host.
 * Our two live addresses tie back to our site. A Lovable preview build gets
 * its own label, and any other host is shown by its own name.
 */
export function siteName(host: string | null | undefined): string {
  const bare = bareHost(host);
  if (!bare) return "Not recorded";
  if (bare === ourSiteHost()) return OUR_SITE_LABEL;
  if (bare === LOVABLE_SITE_HOST) return LOVABLE_SITE_LABEL;
  if (isPreviewHost(bare)) return PREVIEW_SITE_LABEL;
  return bare;
}

export type SiteVisitSummary = {
  /** The stored host, or "" when the event has no site or is a preview build. */
  host: string;
  /** Plain label: our site, the Lovable publish, a preview build, the host name, or "Not recorded". */
  label: string;
  sessions: number;
  /** True for our two live sites; false for preview builds and other hosts. */
  counted: boolean;
};

/**
 * One row per site address for the first event of each session. Only the rows
 * for our two live sites are counted in the traffic numbers; every other row
 * is listed so the owner can see what was left out.
 */
export function siteVisitSummary(events: readonly AnalyticsEvent[]): SiteVisitSummary[] {
  const firstBySession = new Map<string, AnalyticsEvent>();
  for (const event of [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (!firstBySession.has(event.sessionId)) firstBySession.set(event.sessionId, event);
  }
  const rows = new Map<string, SiteVisitSummary>();
  for (const event of firstBySession.values()) {
    const host = bareHost(String(event.properties?.["site"] ?? ""));
    const counted = isOurSiteHost(host);
    const preview = !counted && isPreviewHost(host);
    const key = counted ? host : preview ? "preview" : host || "not-recorded";
    const row = rows.get(key) ?? {
      host: counted ? host : preview ? "" : host,
      label: siteName(host),
      sessions: 0,
      counted,
    };
    row.sessions += 1;
    rows.set(key, row);
  }
  return [...rows.values()].sort(
    (a, b) =>
      Number(b.counted) - Number(a.counted) ||
      b.sessions - a.sessions ||
      a.label.localeCompare(b.label),
  );
}

export type VisitorReport = {
  /** Different browser ids seen in the window. One person on two browsers counts twice. */
  visitors: number;
  /** Browser ids seen for the first time in the window. */
  newVisitors: number;
  /** Browser ids that also visited before the window. */
  returningVisitors: number;
  /** Visits by new visitors in the window. */
  newVisits: number;
  /** Visits by visitors who also came before the window. */
  returningVisits: number;
  /** Visits with no browser id, so new or returning is not known. */
  unknownVisits: number;
};

/**
 * New and returning visitors from the random id the tracker saves in each
 * browser. A visitor is returning when the same id appears in events stored
 * before the window. A visit with no id is counted as unknown, never guessed.
 */
export function visitorReport(
  events: readonly AnalyticsEvent[],
  priorVisitorIds: Iterable<string> = [],
): VisitorReport {
  const seenBefore = new Set(priorVisitorIds);
  const sessionVisitor = new Map<string, string | null>();
  for (const event of [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const id = event.visitorId ?? null;
    if (!sessionVisitor.has(event.sessionId) || (!sessionVisitor.get(event.sessionId) && id)) {
      sessionVisitor.set(event.sessionId, id);
    }
  }
  const fresh = new Set<string>();
  const back = new Set<string>();
  let newVisits = 0;
  let returningVisits = 0;
  let unknownVisits = 0;
  for (const visitor of sessionVisitor.values()) {
    if (!visitor) {
      unknownVisits += 1;
    } else if (seenBefore.has(visitor)) {
      back.add(visitor);
      returningVisits += 1;
    } else {
      fresh.add(visitor);
      newVisits += 1;
    }
  }
  return {
    visitors: fresh.size + back.size,
    newVisitors: fresh.size,
    returningVisitors: back.size,
    newVisits,
    returningVisits,
    unknownVisits,
  };
}

export type TrafficReport = {
  visits: number;
  pageviews: number;
  viewsPerVisit: number;
  bounceRate: number | null;
  byDay: Array<{ date: string; visits: number; pageviews: number }>;
  devices: Array<{ key: string; count: number }>;
  channels: Array<{ key: string; count: number }>;
  countries: Array<{ key: string; count: number }>;
  /** One count per session, under the site that served its first event. */
  sites: Array<{ key: string; count: number }>;
};

function counted(values: Iterable<string>): Array<{ key: string; count: number }> {
  const map = new Map<string, number>();
  for (const value of values) map.set(value, (map.get(value) ?? 0) + 1);
  return [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function trafficReport(
  events: readonly AnalyticsEvent[],
  range: AnalyticsRange = 30,
): TrafficReport {
  const pageviews = events.filter((event) => event.eventType === "pageview");
  const visitSessions = new Set(events.map((event) => event.sessionId));
  const pageviewsBySession = new Map<string, number>();
  for (const view of pageviews) {
    pageviewsBySession.set(view.sessionId, (pageviewsBySession.get(view.sessionId) ?? 0) + 1);
  }
  const sessionsWithPages = pageviewsBySession.size;
  const bounced = [...pageviewsBySession.values()].filter((count) => count === 1).length;

  const days = new Map<string, { visits: Set<string>; pageviews: number }>();
  const today = new Date();
  for (let offset = 0; offset < range; offset += 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const key = date.toISOString().slice(0, 10);
    days.set(key, { visits: new Set(), pageviews: 0 });
  }
  for (const event of events) {
    const bucket = days.get(dayKey(event.createdAt));
    if (!bucket) continue;
    bucket.visits.add(event.sessionId);
    if (event.eventType === "pageview") bucket.pageviews += 1;
  }

  const sessionFirst = new Map<string, AnalyticsEvent>();
  for (const event of [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (!sessionFirst.has(event.sessionId)) sessionFirst.set(event.sessionId, event);
  }
  const firsts = [...sessionFirst.values()];

  return {
    visits: visitSessions.size,
    pageviews: pageviews.length,
    viewsPerVisit: sessionsWithPages
      ? Math.round((pageviews.length / sessionsWithPages) * 100) / 100
      : 0,
    bounceRate: sessionsWithPages ? Math.round((bounced / sessionsWithPages) * 1000) / 10 : null,
    byDay: [...days.entries()]
      .map(([date, bucket]) => ({ date, visits: bucket.visits.size, pageviews: bucket.pageviews }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    devices: counted(firsts.map((event) => String(event.properties?.["device"] ?? "Not recorded"))),
    channels: counted(firsts.map((event) => channelFor(event.utmSource, event.referrer))),
    countries: counted(
      firsts.map((event) => String(event.properties?.["country"] ?? "Not recorded")),
    ),
    sites: counted(firsts.map((event) => siteName(String(event.properties?.["site"] ?? "")))),
  };
}

export type FunnelStepKey =
  | "visited"
  | "explore_grants"
  | "quiz_start"
  | "quiz_done"
  | "profile_saved"
  | "draft_start"
  | "zip_export";

export type FunnelStep = {
  key: FunnelStepKey;
  label: string;
  sessions: number;
  /** Percent of the previous step that reached this step; null on the first step. */
  keptFromPrevious: number | null;
};

const FUNNEL: ReadonlyArray<{
  key: FunnelStepKey;
  label: string;
  reached: (event: AnalyticsEvent) => boolean;
}> = [
  { key: "visited", label: "Visited the site", reached: () => true },
  {
    key: "explore_grants",
    label: "Opened the grant directory",
    reached: (event) => event.eventName === "grant_directory_opened",
  },
  {
    key: "quiz_start",
    label: "Started the match quiz",
    reached: (event) => event.eventName === "smart_match_quiz_started",
  },
  {
    key: "quiz_done",
    label: "Finished the match quiz",
    reached: (event) => event.eventName === "smart_match_quiz_completed",
  },
  {
    key: "profile_saved",
    label: "Saved a profile",
    reached: (event) => event.eventName === "profile_saved",
  },
  {
    key: "draft_start",
    label: "Started a proposal",
    reached: (event) => event.eventName === "grant_proposal_started",
  },
  {
    key: "zip_export",
    label: "Exported an application package",
    reached: (event) => event.eventName === "application_package_exported",
  },
];

export function funnelReport(events: readonly AnalyticsEvent[]): FunnelStep[] {
  const sessionsByStep = FUNNEL.map((step) => {
    const sessions = new Set<string>();
    for (const event of events) if (step.reached(event)) sessions.add(event.sessionId);
    return sessions.size;
  });
  return FUNNEL.map((step, index) => ({
    key: step.key,
    label: step.label,
    sessions: sessionsByStep[index] ?? 0,
    keptFromPrevious:
      index === 0 || !sessionsByStep[index - 1]
        ? null
        : Math.round(((sessionsByStep[index] ?? 0) / (sessionsByStep[index - 1] ?? 1)) * 1000) / 10,
  }));
}

export type GrantDemand = {
  name: string;
  views: number;
  saves: number;
  drafts: number;
};

export function grantLeaderboard(events: readonly AnalyticsEvent[]): GrantDemand[] {
  const rows = new Map<string, GrantDemand>();
  const add = (name: string, key: "views" | "saves" | "drafts") => {
    const row = rows.get(name) ?? { name, views: 0, saves: 0, drafts: 0 };
    row[key] += 1;
    rows.set(name, row);
  };
  for (const event of events) {
    const name = String(
      event.properties?.["grantName"] ?? event.properties?.["grantTitle"] ?? "",
    ).trim();
    if (!name) continue;
    if (event.eventName === "grant_view" || event.eventName === "grant_details_opened") {
      add(name, "views");
    } else if (event.eventName === "grant_saved_toggled" && event.properties?.["saved"] === true) {
      add(name, "saves");
    } else if (event.eventName === "grant_proposal_started") {
      add(name, "drafts");
    }
  }
  return [...rows.values()]
    .sort((a, b) => b.views + b.saves + b.drafts - (a.views + a.saves + a.drafts))
    .slice(0, 12);
}

/** Rule-based advice, each sentence tied to a counted fact. */
export function growthSuggestions(
  traffic: TrafficReport,
  funnel: readonly FunnelStep[],
  demand: readonly GrantDemand[],
): string[] {
  if (traffic.visits < 30) {
    return [
      `Only ${traffic.visits} visit${traffic.visits === 1 ? "" : "s"} in this window. Advice starts after 30, when a pattern can be seen.`,
    ];
  }
  const out: string[] = [];
  if (traffic.bounceRate !== null && traffic.bounceRate >= 70) {
    const mobile = traffic.devices.find((device) => /mobile|phone/i.test(device.key));
    out.push(
      `${traffic.bounceRate}% of visits ended on the first page.${mobile ? ` ${mobile.count} visits came from a phone; check the first screen on a phone.` : ""}`,
    );
  }
  const drop = funnel
    .map((step, index) => ({ step, previous: funnel[index - 1] }))
    .filter((entry) => entry.previous && entry.previous.sessions >= 5)
    .sort((a, b) => (a.step.keptFromPrevious ?? 100) - (b.step.keptFromPrevious ?? 100))[0];
  if (drop && drop.step.keptFromPrevious !== null && drop.step.keptFromPrevious < 70) {
    out.push(
      `Biggest drop: ${drop.step.keptFromPrevious}% continue to "${drop.step.label}". ${drop.previous?.sessions ?? 0} sessions reached the step before.`,
    );
  }
  const top = demand[0];
  if (top) {
    out.push(
      `Most interest: ${top.name} with ${top.views} view${top.views === 1 ? "" : "s"}, ${top.saves} save${top.saves === 1 ? "" : "s"} and ${top.drafts} draft${top.drafts === 1 ? "" : "s"}.`,
    );
  }
  if (!out.length) out.push("No clear bottleneck in this window. Keep collecting events.");
  return out;
}

const pct = (part: number, whole: number): number | null =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;

/** The page path without query words, for grouping clicks and time. */
export function pagePath(path: string | null | undefined): string {
  const bare = (path ?? "").split("?")[0]?.split("#")[0]?.trim() ?? "";
  if (!bare) return "/";
  return bare.length > 1 && bare.endsWith("/") ? bare.slice(0, -1) : bare;
}

export type ClickUsageRow = {
  /** Stable group key: label, page and area. */
  key: string;
  label: string;
  kind: string;
  page: string;
  area: string;
  clicks: number;
  sessions: number;
};

/**
 * The controls people click most, from the stored click events. One row per
 * label on one page and area. Nothing is guessed: only recorded clicks count.
 */
export function clickUsageReport(events: readonly AnalyticsEvent[]): ClickUsageRow[] {
  const rows = new Map<
    string,
    {
      label: string;
      kind: string;
      page: string;
      area: string;
      clicks: number;
      sessions: Set<string>;
    }
  >();
  for (const event of events) {
    if (event.eventName !== "ui_click") continue;
    const label = String(event.properties?.["label"] ?? "").trim();
    if (!label) continue;
    const page = pagePath(String(event.properties?.["page"] ?? event.path));
    const area = String(event.properties?.["area"] ?? "").trim();
    const kind = String(event.properties?.["kind"] ?? "").trim() || "control";
    const key = `${label}|${page}|${area}`;
    const row = rows.get(key) ?? {
      label,
      kind,
      page,
      area,
      clicks: 0,
      sessions: new Set<string>(),
    };
    row.clicks += 1;
    row.sessions.add(event.sessionId);
    rows.set(key, row);
  }
  return [...rows.entries()]
    .map(([key, row]) => ({
      key,
      label: row.label,
      kind: row.kind,
      page: row.page,
      area: row.area,
      clicks: row.clicks,
      sessions: row.sessions.size,
    }))
    .sort(
      (a, b) =>
        b.clicks - a.clicks || a.label.localeCompare(b.label) || a.page.localeCompare(b.page),
    );
}

export type PageTimeRow = {
  page: string;
  totalSeconds: number;
  sessions: number;
  averageSeconds: number;
};

export type TimeOnPageReport = {
  /** True when at least one time_on_page event was stored. */
  recorded: boolean;
  totalSeconds: number;
  sessions: number;
  /** Average visible seconds per visit that sent time, or null when none did. */
  averageSeconds: number | null;
  /** Visits that spent at least 10 seconds on the site. */
  engagedSessions: number;
  pages: PageTimeRow[];
};

const ENGAGED_SECONDS = 10;

/**
 * Time people spent with a page open and visible. A heartbeat sends the time
 * in short pieces, so pieces from the same session and page are added back
 * together before the average is taken.
 */
export function timeOnPageReport(events: readonly AnalyticsEvent[]): TimeOnPageReport {
  const bySessionPage = new Map<string, { page: string; seconds: number }>();
  let recorded = false;
  for (const event of events) {
    if (event.eventName !== "time_on_page") continue;
    const raw = Number(event.properties?.["seconds"] ?? 0);
    if (!Number.isFinite(raw) || raw <= 0) continue;
    recorded = true;
    const page = pagePath(String(event.properties?.["page"] ?? event.path));
    const key = `${event.sessionId}|${page}`;
    const row = bySessionPage.get(key) ?? { page, seconds: 0 };
    row.seconds += raw;
    bySessionPage.set(key, row);
  }
  const sessionTotals = new Map<string, number>();
  const pageTotals = new Map<string, { seconds: number; sessions: number }>();
  for (const [key, row] of bySessionPage) {
    const sessionId = key.slice(0, key.indexOf("|"));
    sessionTotals.set(sessionId, (sessionTotals.get(sessionId) ?? 0) + row.seconds);
    const pageRow = pageTotals.get(row.page) ?? { seconds: 0, sessions: 0 };
    pageRow.seconds += row.seconds;
    pageRow.sessions += 1;
    pageTotals.set(row.page, pageRow);
  }
  let totalSeconds = 0;
  let engagedSessions = 0;
  for (const seconds of sessionTotals.values()) {
    totalSeconds += seconds;
    if (seconds >= ENGAGED_SECONDS) engagedSessions += 1;
  }
  const sessions = sessionTotals.size;
  return {
    recorded,
    totalSeconds,
    sessions,
    averageSeconds: sessions > 0 ? Math.round(totalSeconds / sessions) : null,
    engagedSessions,
    pages: [...pageTotals.entries()]
      .map(([page, row]) => ({
        page,
        totalSeconds: row.seconds,
        sessions: row.sessions,
        averageSeconds: row.sessions > 0 ? Math.round(row.seconds / row.sessions) : 0,
      }))
      .sort((a, b) => b.totalSeconds - a.totalSeconds || a.page.localeCompare(b.page)),
  };
}

export type JourneyStepKey =
  | "visited"
  | "quiz_started"
  | "matches_seen"
  | "account_form_opened"
  | "account_created"
  | "draft_started";

export type JourneyStep = {
  key: JourneyStepKey;
  label: string;
  sessions: number;
  /** Share of the step before that reached this step; null on the first. */
  keptFromPrevious: number | null;
  dropped: number | null;
};

/**
 * The path from a first visit to a first draft. These stages use the new
 * account events, so a zero for an old period can mean "not recorded yet",
 * never "nobody did it".
 */
export function journeyReport(events: readonly AnalyticsEvent[]): JourneyStep[] {
  const sessionsWith = (reached: (event: AnalyticsEvent) => boolean) => {
    const sessions = new Set<string>();
    for (const event of events) if (reached(event)) sessions.add(event.sessionId);
    return sessions.size;
  };
  const names = (event: AnalyticsEvent, list: readonly string[]) => list.includes(event.eventName);
  const counts = [
    sessionsWith(() => true),
    sessionsWith((event) => names(event, ["quiz_started", "smart_match_quiz_started"])),
    sessionsWith((event) =>
      names(event, ["quiz_finished", "smart_match_quiz_completed", "quiz_results_viewed"]),
    ),
    sessionsWith((event) =>
      names(event, ["auth_modal_opened", "signup_cta_clicked", "signup_viewed"]),
    ),
    sessionsWith((event) => names(event, ["signup_succeeded", "sign_up_completed"])),
    sessionsWith((event) => names(event, ["grant_proposal_started", "draft_started"])),
  ];
  const labels: Array<{ key: JourneyStepKey; label: string }> = [
    { key: "visited", label: "Visited the site" },
    { key: "quiz_started", label: "Started the quiz" },
    { key: "matches_seen", label: "Saw their matches" },
    { key: "account_form_opened", label: "Opened the account form" },
    { key: "account_created", label: "Created an account" },
    { key: "draft_started", label: "Started a draft" },
  ];
  return labels.map((stage, index) => {
    const sessions = counts[index] ?? 0;
    const previous = index === 0 ? null : (counts[index - 1] ?? 0);
    return {
      ...stage,
      sessions,
      keptFromPrevious: index === 0 || previous === null ? null : pct(sessions, previous),
      dropped: index === 0 || previous === null ? null : Math.max(0, previous - sessions),
    };
  });
}

/** A change the owner shipped, with the moment its new behaviour began. */
export type AnalyticsChange = {
  id: string;
  /**
   * The exact ISO go-live time when it is known. Leave it null and name the
   * events only the new code sends in goLiveEvents; the report then reads the
   * real go-live time from the first stored one of those events.
   */
  at: string | null;
  /** Event names only the new code sends. The first stored one marks go-live. */
  goLiveEvents?: readonly string[];
  title: string;
  summary: string;
};

export type ChangeMetric = {
  key: string;
  label: string;
  before: number | null;
  after: number | null;
  unit: "count" | "percent" | "seconds" | "number";
};

export type ChangeImpact = {
  change: AnalyticsChange;
  /** The real cutoff time used for before and after, or null when not live yet. */
  at: string | null;
  status: "ready" | "collecting" | "no_before" | "not_live";
  beforeVisits: number;
  afterVisits: number;
  metrics: ChangeMetric[];
};

function usageSummary(events: readonly AnalyticsEvent[]) {
  const sessions = new Set(events.map((event) => event.sessionId));
  const reached = (reachedBy: (event: AnalyticsEvent) => boolean) =>
    new Set(events.filter(reachedBy).map((event) => event.sessionId)).size;
  const names = (event: AnalyticsEvent, list: readonly string[]) => list.includes(event.eventName);
  const visits = sessions.size;
  const quizStarts = reached((event) => names(event, ["quiz_started", "smart_match_quiz_started"]));
  const matches = reached((event) =>
    names(event, ["quiz_finished", "smart_match_quiz_completed", "quiz_results_viewed"]),
  );
  const accounts = reached((event) => names(event, ["signup_succeeded", "sign_up_completed"]));
  const drafts = reached((event) => names(event, ["grant_proposal_started", "draft_started"]));
  const time = timeOnPageReport(events);
  const clicks = events.filter((event) => event.eventName === "ui_click").length;
  return { visits, quizStarts, matches, accounts, drafts, time, clicks };
}

/**
 * The real go-live time of a change. A stated time is used as given. When
 * none is stated, the first stored event that only the new code can send gives
 * the time; a guess is never used. Events after `nowIso` do not count.
 */
function goLiveTime(
  change: AnalyticsChange,
  events: readonly AnalyticsEvent[],
  nowIso: string,
): string | null {
  if (change.at) return change.at;
  const names = change.goLiveEvents ?? [];
  if (!names.length) return null;
  let first: string | null = null;
  for (const event of events) {
    if (!names.includes(event.eventName)) continue;
    if (event.createdAt > nowIso) continue;
    if (first === null || event.createdAt < first) first = event.createdAt;
  }
  return first;
}

/**
 * Before and after each shipped change, using only events inside the current
 * report window. Rates are shown, not raw counts, so unequal halves can be
 * compared. A half with fewer than five visits says it has too little data.
 */
export function changeImpactReport(
  events: readonly AnalyticsEvent[],
  changes: readonly AnalyticsChange[],
  now: Date = new Date(),
): ChangeImpact[] {
  const nowIso = now.toISOString();
  return [...changes]
    .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
    .map((change) => {
      const at = goLiveTime(change, events, nowIso);
      const before = at ? events.filter((event) => event.createdAt < at) : [];
      const after = at
        ? events.filter((event) => event.createdAt >= at && event.createdAt <= nowIso)
        : [];
      const b = usageSummary(before);
      const a = usageSummary(after);
      const rate = (part: number, whole: number) => (whole > 0 ? pct(part, whole) : null);
      const perVisit = (part: number, whole: number) =>
        whole > 0 ? Math.round((part / whole) * 10) / 10 : null;
      const metrics: ChangeMetric[] = [
        { key: "visits", label: "Visits", before: b.visits, after: a.visits, unit: "count" },
        {
          key: "quiz_start",
          label: "Started the quiz (% of visits)",
          before: rate(b.quizStarts, b.visits),
          after: rate(a.quizStarts, a.visits),
          unit: "percent",
        },
        {
          key: "matches_seen",
          label: "Saw matches (% of quiz starters)",
          before: rate(b.matches, b.quizStarts),
          after: rate(a.matches, a.quizStarts),
          unit: "percent",
        },
        {
          key: "accounts",
          label: "Created an account",
          before: b.accounts,
          after: a.accounts,
          unit: "count",
        },
        {
          key: "drafts",
          label: "Started a draft",
          before: b.drafts,
          after: a.drafts,
          unit: "count",
        },
        {
          key: "time",
          label: "Average seconds per visit",
          before: b.time.averageSeconds,
          after: a.time.averageSeconds,
          unit: "seconds",
        },
        {
          key: "clicks",
          label: "Clicks per visit",
          before: perVisit(b.clicks, b.visits),
          after: perVisit(a.clicks, a.visits),
          unit: "number",
        },
      ];
      return {
        change,
        at,
        status: !at
          ? "not_live"
          : a.visits < 5
            ? "collecting"
            : b.visits < 5
              ? "no_before"
              : "ready",
        beforeVisits: b.visits,
        afterVisits: a.visits,
        metrics,
      };
    });
}
