import { describe, expect, it } from "vitest";

import { analyticsVisitorId, isTestTrackingUrl } from "@/lib/analytics/tracker";

describe("analyticsVisitorId", () => {
  it("keeps one random id in localStorage across calls", () => {
    window.localStorage.clear();
    const first = analyticsVisitorId();
    expect(first).toMatch(/^[A-Za-z0-9_-]{8,64}$/u);
    expect(analyticsVisitorId()).toBe(first);
    expect(window.localStorage.getItem("autogrant.analytics.visitor.v1")).toBe(first);
  });

  it("replaces a stored value that is not a valid id", () => {
    window.localStorage.clear();
    window.localStorage.setItem("autogrant.analytics.visitor.v1", "bad id!");
    const next = analyticsVisitorId();
    expect(next).toMatch(/^[A-Za-z0-9_-]{8,64}$/u);
    expect(next).not.toBe("bad id!");
  });
});

describe("isTestTrackingUrl", () => {
  it("marks a test link", () => {
    expect(isTestTrackingUrl("?test=1")).toBe(true);
    expect(isTestTrackingUrl("?grant=skip-10k-growth-grant&test=1")).toBe(true);
    expect(isTestTrackingUrl("?test=1&utm_source=qa")).toBe(true);
  });

  it("leaves an ordinary visit alone", () => {
    expect(isTestTrackingUrl("")).toBe(false);
    expect(isTestTrackingUrl("?test=0")).toBe(false);
    expect(isTestTrackingUrl("?utm_source=linkedin")).toBe(false);
    expect(isTestTrackingUrl("?contest=1")).toBe(false);
  });
});
