import { describe, expect, it } from "vitest";
import { describeFetchTime } from "./freshness";

const at = (iso: string) => new Date(iso);

describe("describeFetchTime", () => {
  it("returns null for missing or invalid timestamps", () => {
    expect(describeFetchTime(null)).toBeNull();
    expect(describeFetchTime(undefined)).toBeNull();
    expect(describeFetchTime("not a date")).toBeNull();
  });

  it("labels a fetch under a minute old as just now", () => {
    const result = describeFetchTime(at("2026-11-30T12:00:00Z"), at("2026-11-30T12:00:30Z"), "UTC");
    expect(result?.label).toBe("Fetched just now");
  });

  it("counts minutes within the first hour", () => {
    const result = describeFetchTime(at("2026-11-30T11:48:00Z"), at("2026-11-30T12:00:00Z"), "UTC");
    expect(result?.label).toBe("Fetched 12 min ago");
  });

  it("shows the clock time for an earlier fetch on the same day", () => {
    const result = describeFetchTime(at("2026-11-30T09:11:00Z"), at("2026-11-30T12:00:00Z"), "UTC");
    expect(result?.label).toBe("Fetched 9:11 AM");
  });

  it("says yesterday for the previous calendar day", () => {
    const result = describeFetchTime(at("2026-11-29T06:00:00Z"), at("2026-11-30T12:00:00Z"), "UTC");
    expect(result?.label).toBe("Fetched yesterday");
  });

  it("still says yesterday for a 23-hour gap that crosses midnight", () => {
    const result = describeFetchTime(at("2026-11-29T23:00:00Z"), at("2026-11-30T22:00:00Z"), "UTC");
    expect(result?.label).toBe("Fetched yesterday");
  });

  it("does not call a record from two calendar days ago yesterday", () => {
    const result = describeFetchTime(at("2026-11-28T22:00:00Z"), at("2026-11-30T12:00:00Z"), "UTC");
    expect(result?.label).toBe("Fetched Nov 28, 2026");
  });

  it("shows the timestamp once the fetch is older than a day", () => {
    const result = describeFetchTime(at("2026-11-27T09:11:00Z"), at("2026-11-30T12:00:00Z"), "UTC");
    expect(result?.label).toBe("Fetched Nov 27, 2026");
    expect(result?.timestamp).toBe("Nov 27, 2026 at 9:11 AM");
  });

  it("accepts ISO strings", () => {
    const result = describeFetchTime("2026-11-30T11:45:00Z", at("2026-11-30T12:00:00Z"), "UTC");
    expect(result?.label).toBe("Fetched 15 min ago");
  });

  it("treats future timestamps as just now instead of negative time", () => {
    const result = describeFetchTime(at("2026-11-30T12:05:00Z"), at("2026-11-30T12:00:00Z"), "UTC");
    expect(result?.label).toBe("Fetched just now");
  });
});
