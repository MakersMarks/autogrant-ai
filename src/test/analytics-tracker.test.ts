import { describe, expect, it } from "vitest";

import { isTestTrackingUrl } from "@/lib/analytics/tracker";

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
