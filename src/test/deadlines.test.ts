import { describe, expect, it } from "vitest";

import {
  collectDeadlines,
  daysUntil,
  deadlineOutlook,
  isIsoDate,
  type DeadlineEntry,
} from "@/lib/grants/deadlines";

const NOW = new Date(2026, 11, 2, 15, 30); // Dec 2, 2026, local time

function item(id: string, date: string, title = `Grant ${id}`) {
  return { id, source: "opportunity" as const, title, date };
}

describe("isIsoDate", () => {
  it("accepts real calendar days and leap days", () => {
    expect(isIsoDate("2026-12-02")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
  });

  it("rejects impossible, descriptive and malformed dates", () => {
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("Rolling")).toBe(false);
    expect(isIsoDate("2026-1-2")).toBe(false);
    expect(isIsoDate("")).toBe(false);
    expect(isIsoDate(null)).toBe(false);
    expect(isIsoDate(undefined)).toBe(false);
  });
});

describe("daysUntil", () => {
  it("counts whole local calendar days in both directions", () => {
    expect(daysUntil("2026-12-02", NOW)).toBe(0);
    expect(daysUntil("2026-12-03", NOW)).toBe(1);
    expect(daysUntil("2026-11-30", NOW)).toBe(-2);
    expect(daysUntil("not-a-date", NOW)).toBeNull();
  });

  it("is not shifted by the time of day", () => {
    expect(daysUntil("2026-12-03", new Date(2026, 11, 2, 23, 59))).toBe(1);
    expect(daysUntil("2026-12-03", new Date(2026, 11, 3, 0, 1))).toBe(0);
  });
});

describe("collectDeadlines", () => {
  it("drops entries without a real date", () => {
    const entries: DeadlineEntry[] = [
      { id: "a", source: "opportunity", title: "Rolling program", date: "Rolling" },
      { id: "b", source: "application", title: "Impossible", date: "2026-02-30" },
      { id: "c", source: "application", title: "Real", date: "2026-12-15" },
    ];
    expect(collectDeadlines(entries).map((entry) => entry.id)).toEqual(["c"]);
  });

  it("deduplicates ids, keeping the first record", () => {
    const entries: DeadlineEntry[] = [
      { id: "a", source: "application", title: "First", date: "2026-12-15" },
      { id: "a", source: "application", title: "Second", date: "2026-12-20" },
    ];
    const result = collectDeadlines(entries);
    expect(result).toHaveLength(1);
    expect(result[0]!.title).toBe("First");
  });

  it("sorts by date, then title", () => {
    const result = collectDeadlines([
      { id: "c", source: "opportunity", title: "C", date: "2027-01-01" },
      { id: "b", source: "opportunity", title: "B", date: "2026-12-15" },
      { id: "a", source: "opportunity", title: "A", date: "2026-12-15" },
    ]);
    expect(result.map((entry) => entry.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps only http(s) links and trims long text", () => {
    const result = collectDeadlines([
      {
        id: "a",
        source: "opportunity",
        title: "A",
        date: "2026-12-15",
        url: "javascript:alert(1)",
      },
      {
        id: "b",
        source: "opportunity",
        title: "B",
        date: "2026-12-15",
        url: "https://example.gov/apply",
        detail: "x".repeat(400),
      },
    ]);
    expect(result[0]!.url).toBeUndefined();
    expect(result[1]!.url).toBe("https://example.gov/apply");
    expect(result[1]!.detail).toHaveLength(240);
  });
});

describe("deadlineOutlook", () => {
  it("counts the next 7 and next 30 days without double counting", () => {
    expect(
      deadlineOutlook(
        [
          item("past", "2026-11-01"),
          item("week", "2026-12-05"),
          item("month", "2026-12-20"),
          item("later", "2027-03-01"),
        ],
        NOW,
      ),
    ).toEqual({ overdue: 1, thisWeek: 1, next30: 1, total: 4 });
  });

  it("returns zeros for an empty list", () => {
    expect(deadlineOutlook([], NOW)).toEqual({ overdue: 0, thisWeek: 0, next30: 0, total: 0 });
  });
});
