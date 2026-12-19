import { describe, expect, it } from "vitest";

import {
  LOVABLE_SITE_HOST,
  LOVABLE_SITE_LABEL,
  OUR_SITE_LABEL,
  PREVIEW_SITE_LABEL,
  channelFor,
  cleanProperties,
  funnelReport,
  grantLeaderboard,
  growthSuggestions,
  isAnalyticsOwner,
  isOurSiteHost,
  ourSiteHost,
  ourSiteHosts,
  sanitizeEvent,
  siteName,
  siteVisitSummary,
  trafficReport,
  visitorReport,
  type AnalyticsEvent,
} from "@/lib/analytics/events";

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
