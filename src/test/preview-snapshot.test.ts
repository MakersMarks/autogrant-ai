import { beforeEach, describe, expect, it } from "vitest";

import {
  PREVIEW_SNAPSHOT_STORAGE_KEY,
  parsePreviewSnapshot,
  readCachedPreviewSnapshot,
  writeCachedPreviewSnapshot,
} from "@/lib/grants/preview-snapshot";
import { hasPreviewFacts, isBusinessPreviewProgram } from "@/lib/grants/preview-ranking";

const row = {
  id: "grant-1",
  title: "Main Street Facade Grant",
  funder_name: "City of Example",
  funder: "City of Example",
  amount_max: 15000,
  close_date: "2027-03-01T00:00:00+00:00",
  is_rolling: false,
  states: ["ia"],
  summary_text: "Storefront improvements for small businesses.",
  deadline_text: null,
};

describe("parsePreviewSnapshot", () => {
  it("keeps a valid snapshot and normalizes its rows", () => {
    const snapshot = parsePreviewSnapshot({
      updatedAt: "2026-12-07T00:00:00.000Z",
      programs: [row, { id: "missing-title" }, "", null],
    });
    expect(snapshot?.updatedAt).toBe("2026-12-07T00:00:00.000Z");
    expect(snapshot?.programs).toHaveLength(1);
    expect(snapshot?.programs[0]).toMatchObject({
      id: "grant-1",
      close_date: "2027-03-01",
      states: ["IA"],
      origin: "live",
    });
  });

  it("rejects a file without a usable date or programs", () => {
    expect(parsePreviewSnapshot(null)).toBeNull();
    expect(parsePreviewSnapshot({ programs: [row] })).toBeNull();
    expect(parsePreviewSnapshot({ updatedAt: "not a date", programs: [row] })).toBeNull();
    expect(parsePreviewSnapshot({ updatedAt: "2026-12-07T00:00:00.000Z", programs: [] })).toBeNull();
  });

  it("drops rows with an unreadable close date rather than guessing", () => {
    const snapshot = parsePreviewSnapshot({
      updatedAt: "2026-12-07T00:00:00.000Z",
      programs: [{ ...row, close_date: "check the website" }],
    });
    expect(snapshot?.programs[0]?.close_date).toBeNull();
  });
});

describe("preview snapshot cache", () => {
  beforeEach(() => window.localStorage.clear());

  it("round-trips the last good snapshot", () => {
    expect(readCachedPreviewSnapshot()).toBeNull();
    writeCachedPreviewSnapshot({
      updatedAt: "2026-12-07T00:00:00.000Z",
      programs: [row as never],
    });
    expect(window.localStorage.getItem(PREVIEW_SNAPSHOT_STORAGE_KEY)).toContain("grant-1");
    expect(readCachedPreviewSnapshot()?.programs).toHaveLength(1);
  });

  it("ignores a damaged cache instead of rendering it", () => {
    window.localStorage.setItem(PREVIEW_SNAPSHOT_STORAGE_KEY, "{not json");
    expect(readCachedPreviewSnapshot()).toBeNull();
  });
});

describe("preview relevance", () => {
  it.each([
    "2027 STEM Teacher Externships Educator Application",
    "Arts Project Support",
    "Graduate Student Research Fellowship",
    "Summer Camp Scholarships",
    "Rural Arts Facilities Fund",
  ])("keeps non-business programs out: %s", (title) => {
    expect(isBusinessPreviewProgram({ title })).toBe(false);
  });

  it("uses the funder name too, not just the title", () => {
    expect(
      isBusinessPreviewProgram({
        title: "Partnership Support",
        funder_name: "Tennessee Arts Commission",
        funder: "Tennessee Arts Commission",
      }),
    ).toBe(false);
    expect(
      isBusinessPreviewProgram({ title: "Partnership Support", funder_name: "City of Example" }),
    ).toBe(true);
  });

  it.each([
    "Main Street Facade Grant",
    "Small Business Growth Incentives",
    "Microenterprise Assistance Program",
    "Commercial Façade Grant Program",
  ])("keeps business programs: %s", (title) => {
    expect(isBusinessPreviewProgram({ title })).toBe(true);
  });

  it("needs an amount and a future date or a rolling window", () => {
    expect(hasPreviewFacts(row, "2026-12-07")).toBe(true);
    expect(hasPreviewFacts({ ...row, close_date: "2026-12-01" }, "2026-12-07")).toBe(false);
    expect(hasPreviewFacts({ ...row, close_date: null }, "2026-12-07")).toBe(false);
    expect(
      hasPreviewFacts({ ...row, close_date: null, is_rolling: true }, "2026-12-07"),
    ).toBe(true);
    expect(hasPreviewFacts({ ...row, amount_max: null }, "2026-12-07")).toBe(false);
  });
});
