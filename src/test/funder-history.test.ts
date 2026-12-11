import { beforeEach, describe, expect, it } from "vitest";

import {
  hasFunderHistory,
  loadFunderHistory,
  saveFunderHistory,
  type FunderHistoryRecord,
} from "@/lib/grants/funder-history";

const record = (overrides: Partial<FunderHistoryRecord> = {}): FunderHistoryRecord => ({
  grantId: "grant-a",
  funderName: "Example Foundation",
  checkedOn: "2026-12-11",
  pastAwards: "2024 — $25,000 to a Cedar Rapids food business.",
  averageAward: "$10,000–$50,000",
  priorities: "Food access and small business growth.",
  relationships: "",
  notes: "Candid profile checked on 2026-12-11.",
  complete: true,
  ...overrides,
});

describe("funder history storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("saves and loads a complete record for one grant", () => {
    saveFunderHistory(record());

    expect(loadFunderHistory("grant-a")).toMatchObject({
      funderName: "Example Foundation",
      pastAwards: "2024 — $25,000 to a Cedar Rapids food business.",
      complete: true,
    });
    expect(hasFunderHistory("grant-a")).toBe(true);
    expect(loadFunderHistory("grant-b")).toBeNull();
  });

  it("keeps an incomplete draft from marking the research step done", () => {
    saveFunderHistory(record({ complete: false }));

    expect(loadFunderHistory("grant-a")?.complete).toBe(false);
    expect(hasFunderHistory("grant-a")).toBe(false);
  });

  it("scopes records to the signed-in account", () => {
    saveFunderHistory(record(), "user-a");
    saveFunderHistory(record({ funderName: "Other Foundation" }), "user-b");

    expect(loadFunderHistory("grant-a", "user-a")?.funderName).toBe("Example Foundation");
    expect(loadFunderHistory("grant-a", "user-b")?.funderName).toBe("Other Foundation");
    expect(loadFunderHistory("grant-a", "user-c")).toBeNull();
  });

  it("keeps other grants when one record is saved", () => {
    saveFunderHistory(record());
    saveFunderHistory(record({ grantId: "grant-b", funderName: "Second Fund" }));

    expect(loadFunderHistory("grant-a")?.funderName).toBe("Example Foundation");
    expect(loadFunderHistory("grant-b")?.funderName).toBe("Second Fund");
  });

  it("ignores a corrupted browser record", () => {
    window.localStorage.setItem("autogrant.funderHistory:guest", "{not-json");

    expect(loadFunderHistory("grant-a")).toBeNull();
    expect(hasFunderHistory("grant-a")).toBe(false);
  });
});
