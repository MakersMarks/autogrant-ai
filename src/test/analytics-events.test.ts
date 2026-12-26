import { describe, expect, it } from "vitest";

import {
  LOVABLE_SITE_HOST,
  LOVABLE_SITE_LABEL,
  OUR_SITE_LABEL,
  PREVIEW_SITE_LABEL,
  changeImpactReport,
  channelFor,
  cleanProperties,
  clickUsageReport,
  funnelReport,
  grantLeaderboard,
  growthSuggestions,
  isAnalyticsOwner,
  isOurSiteHost,
  journeyReport,
  ourSiteHost,
  ourSiteHosts,
  sanitizeEvent,
  siteName,
  siteVisitSummary,
  timeOnPageReport,
  trafficReport,
  visitorReport,
  type AnalyticsEvent,
} from "@/lib/analytics/events";
import { clickInfoFor } from "@/lib/analytics/tracker";

const event = (over: Partial<AnalyticsEvent> = {}): AnalyticsEvent => ({
  id: "e1",
  sessionId: "session-0001",
  eventType: "pageview",
  eventName: "page_view",
  path: "/",
  properties: { device: "mobile" },
  createdAt: "2026-12-09T12:00:00.000Z",
  ...over,
});

describe("analytics event cleaning", () => {
  it("keeps only the fields the table allows", () => {
    expect(
      sanitizeEvent({
        sessionId: "session-0001",
        eventType: "pageview",
        eventName: "page_view",
        path: "/?try=1",
        referrer: "https://www.google.com/",
        utmSource: "google",
        properties: { device: "mobile", nested: { evil: true }, count: 2, ok: null },
        junk: "dropped",
      }),
    ).toEqual({
      sessionId: "session-0001",
      eventType: "pageview",
      eventName: "page_view",
      path: "/?try=1",
      referrer: "https://www.google.com/",
      utmSource: "google",
      properties: { device: "mobile", count: 2, ok: null },
    });
  });

  it("rejects a short session id, an unknown event type and an empty name", () => {
    expect(
      sanitizeEvent({ sessionId: "abc", eventType: "pageview", eventName: "page_view" }),
    ).toBeNull();
    expect(
      sanitizeEvent({ sessionId: "session-0001", eventType: "click", eventName: "page_view" }),
    ).toBeNull();
    expect(
      sanitizeEvent({ sessionId: "session-0001", eventType: "pageview", eventName: "  " }),
    ).toBeNull();
  });

  it("keeps a valid browser visitor id and drops a bad one", () => {
    const base = {
      sessionId: "session-0001",
      eventType: "pageview",
      eventName: "page_view",
      path: "/",
    };
    expect(sanitizeEvent({ ...base, visitorId: "visitor-0001" })).toMatchObject({
      visitorId: "visitor-0001",
    });
    const bad = sanitizeEvent({ ...base, visitorId: "x" });
    expect(bad).toBeTruthy();
    expect(bad?.visitorId).toBeUndefined();
  });

  it("drops arrays and oversized property bags", () => {
    expect(cleanProperties([1, 2, 3])).toEqual({});
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]));
    expect(Object.keys(cleanProperties(many))).toHaveLength(16);
  });

  it("names the owner account only on an exact email match", () => {
    expect(isAnalyticsOwner("Owner@Example.com ", "owner@example.com")).toBe(true);
    expect(isAnalyticsOwner("other@example.com", "owner@example.com")).toBe(false);
    expect(isAnalyticsOwner("", "owner@example.com")).toBe(false);
    expect(isAnalyticsOwner("owner@example.com", ["other@example.com", "owner@example.com"])).toBe(
      true,
    );
    expect(isAnalyticsOwner("other@example.com", [])).toBe(false);
  });
});

describe("traffic report", () => {
  it("counts visits, pageviews, bounce and first-visit channels", () => {
    const events = [
      event({ id: "1", sessionId: "session-0001", createdAt: "2026-12-09T09:00:00.000Z" }),
      event({
        id: "2",
        sessionId: "session-0002",
        createdAt: "2026-12-09T10:00:00.000Z",
        referrer: "https://www.google.com/",
      }),
      event({ id: "3", sessionId: "session-0002", createdAt: "2026-12-09T10:01:00.000Z" }),
    ];
    const report = trafficReport(events, 7);
    expect(report.visits).toBe(2);
    expect(report.pageviews).toBe(3);
    expect(report.bounceRate).toBe(50);
    expect(report.channels).toEqual([
      { key: "Direct", count: 1 },
      { key: "Organic search", count: 1 },
    ]);
    expect(report.devices).toEqual([{ key: "mobile", count: 2 }]);
  });

  it("ties both live sites to our site and names every other host", () => {
    const real = ourSiteHost();
    expect(ourSiteHosts()).toEqual([real, LOVABLE_SITE_HOST]);
    expect(isOurSiteHost(real)).toBe(true);
    expect(isOurSiteHost(`www.${real}`)).toBe(true);
    expect(isOurSiteHost(LOVABLE_SITE_HOST)).toBe(true);
    expect(isOurSiteHost("makersmarks-autogrant-ai.example.workers.dev")).toBe(false);
    expect(isOurSiteHost("id-preview--abc.lovable.app")).toBe(false);
    expect(isOurSiteHost("")).toBe(false);
    expect(siteName(real)).toBe(OUR_SITE_LABEL);
    expect(siteName(LOVABLE_SITE_HOST)).toBe(LOVABLE_SITE_LABEL);
    expect(siteName("makersmarks-autogrant-ai.example.workers.dev")).toBe(
      "makersmarks-autogrant-ai.example.workers.dev",
    );
    expect(siteName("id-preview--abc.lovable.app")).toBe(PREVIEW_SITE_LABEL);
    expect(siteName("preview--autograntai.lovable.app")).toBe(PREVIEW_SITE_LABEL);
    expect(siteName("autogrant.example.com")).toBe("autogrant.example.com");
    expect(siteName("")).toBe("Not recorded");
  });

  it("counts each session under the site that served it and lists what is not counted", () => {
    const real = ourSiteHost();
    const events = [
      event({ id: "1", sessionId: "session-0001", properties: { site: real } }),
      event({ id: "2", sessionId: "session-0001", properties: { site: real } }),
      event({
        id: "3",
        sessionId: "session-0002",
        properties: { site: LOVABLE_SITE_HOST },
      }),
      event({ id: "4", sessionId: "session-0003", properties: {} }),
      event({
        id: "5",
        sessionId: "session-0004",
        properties: { site: "id-preview--abc.lovable.app" },
      }),
      event({
        id: "6",
        sessionId: "session-0005",
        properties: { site: "id-preview-123--abc.lovable.app" },
      }),
    ];

    const report = trafficReport(events, 7);
    expect(report.visits).toBe(5);
    expect(report.sites).toEqual(
      expect.arrayContaining([
        { key: OUR_SITE_LABEL, count: 1 },
        { key: LOVABLE_SITE_LABEL, count: 1 },
        { key: "Not recorded", count: 1 },
        { key: PREVIEW_SITE_LABEL, count: 2 },
      ]),
    );

    const summary = siteVisitSummary(events);
    expect(summary.filter((row) => row.counted)).toHaveLength(2);
    expect(summary.find((row) => row.host === real)).toEqual({
      host: real,
      label: OUR_SITE_LABEL,
      sessions: 1,
      counted: true,
    });
    expect(summary.find((row) => row.host === LOVABLE_SITE_HOST)).toEqual({
      host: LOVABLE_SITE_HOST,
      label: LOVABLE_SITE_LABEL,
      sessions: 1,
      counted: true,
    });
    expect(summary.find((row) => row.label === PREVIEW_SITE_LABEL)).toEqual({
      host: "",
      label: PREVIEW_SITE_LABEL,
      sessions: 2,
      counted: false,
    });
    expect(summary.find((row) => row.label === "Not recorded")).toEqual({
      host: "",
      label: "Not recorded",
      sessions: 1,
      counted: false,
    });
  });

  it("classifies AI, social and marketing sources", () => {
    expect(channelFor(null, "https://chatgpt.com/")).toBe("Search / AI");
    expect(channelFor(null, "https://www.linkedin.com/feed")).toBe("Social");
    expect(channelFor("newsletter", "https://example.com/")).toBe("newsletter");
    expect(channelFor(null, "")).toBe("Direct");
  });
});

describe("funnel and demand", () => {
  const events = [
    event({ id: "a", sessionId: "s-10000001" }),
    event({ id: "b", sessionId: "s-10000001", eventName: "grant_directory_opened" }),
    event({ id: "c", sessionId: "s-10000001", eventName: "smart_match_quiz_started" }),
    event({ id: "d", sessionId: "s-10000002" }),
    event({ id: "e", sessionId: "s-10000002", eventName: "grant_directory_opened" }),
    event({ id: "f", sessionId: "s-10000002", eventName: "smart_match_quiz_started" }),
    event({ id: "g", sessionId: "s-10000002", eventName: "smart_match_quiz_completed" }),
  ];

  it("counts unique sessions at each funnel step", () => {
    const funnel = funnelReport(events);
    expect(funnel.map((step) => step.sessions)).toEqual([2, 2, 2, 1, 0, 0, 0]);
    expect(funnel[3]?.keptFromPrevious).toBe(50);
  });

  it("ranks grants by views, saves and drafts", () => {
    const demand = grantLeaderboard([
      event({ eventName: "grant_details_opened", properties: { grantName: "Amber Grant" } }),
      event({ eventName: "grant_details_opened", properties: { grantName: "Amber Grant" } }),
      event({ eventName: "grant_details_opened", properties: { grantName: "Galaxy Grant" } }),
      event({
        eventName: "grant_saved_toggled",
        properties: { grantName: "Galaxy Grant", saved: true },
      }),
    ]);
    expect(demand[0]).toEqual({ name: "Amber Grant", views: 2, saves: 0, drafts: 0 });
    expect(demand[1]).toEqual({ name: "Galaxy Grant", views: 1, saves: 1, drafts: 0 });
  });

  it("counts different browsers and tells new visitors from returning ones", () => {
    const events = [
      event({ id: "1", sessionId: "session-0001", visitorId: "visitor-aaa" }),
      event({ id: "2", sessionId: "session-0001", visitorId: "visitor-aaa" }),
      event({ id: "3", sessionId: "session-0002", visitorId: "visitor-aaa" }),
      event({ id: "4", sessionId: "session-0003", visitorId: "visitor-bbb" }),
      event({
        id: "5",
        sessionId: "session-0004",
        visitorId: "visitor-ccc",
        createdAt: "2026-12-10T12:00:00.000Z",
      }),
    ];
    expect(visitorReport(events, ["visitor-ccc"])).toEqual({
      visitors: 3,
      newVisitors: 2,
      returningVisitors: 1,
      newVisits: 3,
      returningVisits: 1,
      unknownVisits: 0,
    });
  });

  it("counts visits with no browser id as unknown, never as new or returning", () => {
    const events = [
      event({ id: "1", sessionId: "session-0001" }),
      event({ id: "2", sessionId: "session-0002" }),
      event({ id: "3", sessionId: "session-0003", visitorId: "visitor-aaa" }),
      event({ id: "4", sessionId: "session-0003", visitorId: "visitor-aaa" }),
    ];
    expect(visitorReport(events)).toEqual({
      visitors: 1,
      newVisitors: 1,
      returningVisitors: 0,
      newVisits: 1,
      returningVisits: 0,
      unknownVisits: 2,
    });
  });

  it("says there is not enough data instead of inventing advice", () => {
    const report = trafficReport([]);
    const advice = growthSuggestions(report, funnelReport([]), []);
    expect(advice).toHaveLength(1);
    expect(advice[0]).toContain("Only 0 visits");
  });

  it("ties each suggestion to a counted fact", () => {
    const many = Array.from({ length: 40 }, (_, index) =>
      event({
        id: `v${index}`,
        sessionId: `session-${String(index).padStart(4, "0")}`,
        properties: { device: index % 2 === 0 ? "mobile" : "desktop" },
        createdAt: "2026-12-09T12:00:00.000Z",
      }),
    );
    const advice = growthSuggestions(trafficReport(many, 30), funnelReport(many), []);
    expect(advice[0]).toContain("100% of visits ended on the first page.");
    expect(advice[0]).toContain("20 visits came from a phone");
  });
});

describe("usage reports", () => {
  it("groups tested clicks by label, page and section", () => {
    const rows = clickUsageReport([
      event({
        id: "c1",
        sessionId: "session-0001",
        eventName: "ui_click",
        path: "/?utm=x",
        properties: {
          label: "Save my matches",
          page: "/discover-profile",
          area: "Your matches",
          kind: "link",
        },
      }),
      event({
        id: "c2",
        sessionId: "session-0002",
        eventName: "ui_click",
        path: "/discover-profile",
        properties: {
          label: "Save my matches",
          page: "/discover-profile",
          area: "Your matches",
          kind: "link",
        },
      }),
      event({
        id: "c3",
        sessionId: "session-0002",
        eventName: "ui_click",
        path: "/",
        properties: { label: "Take the 2-min quiz", page: "/", area: "Hero", kind: "link" },
      }),
    ]);
    expect(rows[0]).toMatchObject({
      label: "Save my matches",
      page: "/discover-profile",
      area: "Your matches",
      clicks: 2,
      sessions: 2,
    });
    expect(rows[1]).toMatchObject({ label: "Take the 2-min quiz", clicks: 1 });
  });

  it("adds time heartbeats per session and page", () => {
    const report = timeOnPageReport([
      event({
        id: "t1",
        sessionId: "session-0001",
        eventName: "time_on_page",
        properties: { seconds: 15, page: "/discover-profile" },
      }),
      event({
        id: "t2",
        sessionId: "session-0001",
        eventName: "time_on_page",
        properties: { seconds: 10, page: "/discover-profile" },
      }),
      event({
        id: "t3",
        sessionId: "session-0002",
        eventName: "time_on_page",
        properties: { seconds: 4, page: "/" },
      }),
    ]);
    expect(report.recorded).toBe(true);
    expect(report.totalSeconds).toBe(29);
    expect(report.sessions).toBe(2);
    expect(report.averageSeconds).toBe(15);
    expect(report.engagedSessions).toBe(1);
    expect(report.pages[0]).toMatchObject({
      page: "/discover-profile",
      totalSeconds: 25,
      sessions: 1,
    });
  });

  it("shows not recorded when no time events exist", () => {
    expect(timeOnPageReport([event()]).recorded).toBe(false);
    expect(timeOnPageReport([event()]).averageSeconds).toBeNull();
  });

  it("counts the main journey from visit to draft", () => {
    const journey = journeyReport([
      event({ id: "1", sessionId: "s-10000001", eventName: "page_view" }),
      event({ id: "2", sessionId: "s-10000001", eventName: "quiz_started" }),
      event({ id: "3", sessionId: "s-10000001", eventName: "quiz_finished" }),
      event({ id: "4", sessionId: "s-10000001", eventName: "auth_modal_opened" }),
      event({ id: "5", sessionId: "s-10000001", eventName: "signup_succeeded" }),
      event({ id: "6", sessionId: "s-10000001", eventName: "grant_proposal_started" }),
      event({ id: "7", sessionId: "s-20000002", eventName: "quiz_started" }),
    ]);
    expect(journey.map((step) => step.sessions)).toEqual([2, 2, 1, 1, 1, 1]);
    expect(journey[1]?.keptFromPrevious).toBe(100);
    expect(journey[2]?.keptFromPrevious).toBe(50);
  });

  it("compares before and after a change, and says when data is still low", () => {
    const change = { id: "c", at: "2026-12-10T00:00:00.000Z", title: "Change", summary: "" };
    const many = (prefix: string, count: number, at: string) =>
      Array.from({ length: count }, (_, index) =>
        event({
          id: `${prefix}${index}`,
          sessionId: `${prefix}-session-${index}-0001`,
          createdAt: at,
          eventName: index === 0 ? "quiz_started" : "page_view",
        }),
      );
    const impacts = changeImpactReport(
      [...many("b", 10, "2026-12-09T10:00:00.000Z"), ...many("a", 10, "2026-12-11T10:00:00.000Z")],
      [change],
      new Date("2026-12-12T00:00:00.000Z"),
    );
    expect(impacts[0]?.status).toBe("ready");
    expect(impacts[0]?.metrics.find((metric) => metric.key === "quiz_start")?.before).toBe(10);
    expect(impacts[0]?.metrics.find((metric) => metric.key === "quiz_start")?.after).toBe(10);
    const collecting = changeImpactReport(
      [event({ id: "one", sessionId: "s-10000001", createdAt: "2026-12-11T10:00:00.000Z" })],
      [change],
      new Date("2026-12-12T00:00:00.000Z"),
    );
    expect(collecting[0]?.status).toBe("collecting");
  });

  it("finds the real go-live time from the first new event, never a guess", () => {
    const change = {
      id: "c",
      at: null,
      goLiveEvents: ["ui_click", "time_on_page"],
      title: "Change",
      summary: "",
    };
    const visits = (prefix: string, count: number, at: string) =>
      Array.from({ length: count }, (_, index) =>
        event({
          id: `${prefix}${index}`,
          sessionId: `${prefix}-session-${index}-0001`,
          createdAt: at,
        }),
      );
    const before = visits("b", 6, "2026-12-09T10:00:00.000Z");
    // A visit in the gap is before the first live proof, so it stays in before.
    const gap = event({
      id: "gap",
      sessionId: "gap-session-0001",
      createdAt: "2026-12-11T09:00:00.000Z",
    });
    const after = visits("a", 6, "2026-12-11T10:00:00.000Z").map((row, index) =>
      index === 0
        ? { ...row, eventName: "ui_click", properties: { label: "Save my matches" } }
        : row,
    );
    const impacts = changeImpactReport(
      [...before, gap, ...after],
      [change],
      new Date("2026-12-12T00:00:00.000Z"),
    );
    expect(impacts[0]?.at).toBe("2026-12-11T10:00:00.000Z");
    expect(impacts[0]?.beforeVisits).toBe(7);
    expect(impacts[0]?.afterVisits).toBe(6);
    expect(impacts[0]?.status).toBe("ready");
    const notLive = changeImpactReport(before, [change], new Date("2026-12-12T00:00:00.000Z"));
    expect(notLive[0]?.at).toBeNull();
    expect(notLive[0]?.status).toBe("not_live");
  });

  it("reads a click label from the control and skips a blank one", () => {
    document.body.innerHTML =
      '<section aria-label="Quiz results"><a href="/?signin=1&amp;mode=signup"><span>Save my matches</span></a><button aria-label="Leave quiz"></button><div id="empty"></div></section>';
    const link = document.querySelector("a")!;
    expect(clickInfoFor(link.querySelector("span")!, "http://localhost:3000")).toMatchObject({
      label: "Save my matches",
      tag: "a",
      kind: "link",
      target: "/",
      area: "Quiz results",
    });
    expect(clickInfoFor(document.querySelector("button")!, "http://localhost:3000")).toMatchObject({
      label: "Leave quiz",
      kind: "button",
    });
    expect(clickInfoFor(document.querySelector("#empty")!, "http://localhost:3000")).toBeNull();
  });

  it("reads image alt text and checkbox labels without values", () => {
    document.body.innerHTML =
      '<a href="/"><img alt="AutoGrant home"></a><label for="agree">I agree to the terms</label><input id="agree" type="checkbox" value="secret-value" checked><button><img alt="Close menu"></button>';
    const link = document.querySelector("a")!;
    expect(clickInfoFor(link.querySelector("img")!, "http://localhost:3000")).toMatchObject({
      label: "AutoGrant home",
      kind: "link",
    });
    expect(clickInfoFor(document.querySelector("input")!, "http://localhost:3000")).toMatchObject({
      label: "I agree to the terms",
      kind: "checkbox",
    });
    expect(clickInfoFor(document.querySelector("button")!, "http://localhost:3000")).toMatchObject({
      label: "Close menu",
      kind: "button",
    });
  });
});
