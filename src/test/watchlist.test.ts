import { describe, expect, it } from "vitest";

import {
  MAX_SAVED_GRANTS,
  loadSavedGrants,
  parseSavedGrants,
  removeSavedGrant,
  savedGrantFrom,
  savedGrantsStorageKey,
  saveSavedGrants,
  toggleSavedGrant,
  type SavedGrant,
} from "@/lib/grants/watchlist";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

const NOW = new Date("2026-12-02T12:00:00.000Z");
const base = { id: "g-1", title: "Mining grant", funder: "Example Fund" };

describe("savedGrantFrom", () => {
  it("normalizes a real date, amount, source and http link", () => {
    const grant = savedGrantFrom(
      {
        ...base,
        deadline: "2026-12-15",
        amount: "Up to $25,000",
        source: "Federal — Grants.gov",
        url: "https://example.gov/apply",
      },
      NOW,
    );
    expect(grant).toEqual({
      id: "g-1",
      title: "Mining grant",
      funder: "Example Fund",
      savedAt: NOW.toISOString(),
      deadline: "2026-12-15",
      amount: "Up to $25,000",
      source: "Federal — Grants.gov",
      url: "https://example.gov/apply",
    });
  });

  it("drops descriptive deadlines and unsafe links instead of guessing", () => {
    for (const deadline of ["Rolling", "Check current cycle", "2026-02-30", ""]) {
      expect(savedGrantFrom({ ...base, deadline }, NOW)?.deadline).toBeUndefined();
    }
    expect(savedGrantFrom({ ...base, url: "javascript:alert(1)" }, NOW)?.url).toBeUndefined();
    expect(savedGrantFrom({ ...base, url: "not a url" }, NOW)?.url).toBeUndefined();
  });

  it("requires an id and a title", () => {
    expect(savedGrantFrom({ id: "", title: "Missing id" }, NOW)).toBeNull();
    expect(savedGrantFrom({ id: "x", title: "   " }, NOW)).toBeNull();
  });

  it("keeps exact deadline detail without a stale computed next date", () => {
    const grant = savedGrantFrom(
      {
        ...base,
        deadline: "2027-01-31",
        deadlineDetail: {
          time: "11:59 p.m.",
          timeZone: "Pacific",
          cadence: "monthly",
          repeatLastDay: true,
          nextExpectedDate: "2099-01-01",
        },
      },
      NOW,
    );
    expect(grant?.deadlineDetail).toEqual({
      time: "11:59 p.m.",
      timeZone: "Pacific",
      cadence: "monthly",
      repeatLastDay: true,
    });
    const roundTrip = parseSavedGrants(JSON.stringify([grant]));
    expect(roundTrip[0]?.deadlineDetail).toEqual(grant?.deadlineDetail);
  });

  it("keeps classification fields for later filtering", () => {
    const grant = savedGrantFrom(
      {
        ...base,
        title: "Heartland Growth Program",
        summaryText: "Primarily as loans or royalty arrangements.",
        requiresRepayment: true,
      },
      NOW,
    );
    expect(grant?.summaryText).toBe("Primarily as loans or royalty arrangements.");
    expect(grant?.requiresRepayment).toBe(true);
  });
});

describe("toggleSavedGrant", () => {
  it("adds at the top and removes on the second toggle", () => {
    const one = toggleSavedGrant([], { ...base, deadline: "2026-12-15" }, NOW);
    expect(one.map((grant) => grant.id)).toEqual(["g-1"]);

    const two = toggleSavedGrant(one, { id: "g-2", title: "Second" }, NOW);
    expect(two.map((grant) => grant.id)).toEqual(["g-2", "g-1"]);

    expect(toggleSavedGrant(two, base, NOW).map((grant) => grant.id)).toEqual(["g-2"]);
  });

  it("keeps the updated deadline when an opportunity is removed and saved again", () => {
    const first = toggleSavedGrant([], { ...base, deadline: "2026-12-15" }, NOW);
    const removed = toggleSavedGrant(first, base, NOW);
    expect(removed).toEqual([]);

    const again = toggleSavedGrant(removed, { ...base, deadline: "2027-01-10" }, NOW);
    expect(again).toHaveLength(1);
    expect(again[0]!.deadline).toBe("2027-01-10");
  });

  it("caps the list", () => {
    let grants: SavedGrant[] = [];
    for (let index = 0; index < MAX_SAVED_GRANTS + 10; index += 1) {
      grants = toggleSavedGrant(grants, { id: `g-${index}`, title: `Grant ${index}` }, NOW);
    }
    expect(grants).toHaveLength(MAX_SAVED_GRANTS);
    expect(grants[0]!.id).toBe(`g-${MAX_SAVED_GRANTS + 9}`);
  });
});

describe("parseSavedGrants", () => {
  it("returns an empty list for missing or corrupt storage", () => {
    expect(parseSavedGrants(null)).toEqual([]);
    expect(parseSavedGrants("not json")).toEqual([]);
    expect(parseSavedGrants("{}")).toEqual([]);
  });

  it("round-trips the classification fields", () => {
    const parsed = parseSavedGrants(
      JSON.stringify([
        {
          id: "a",
          title: "A",
          funder: "F",
          savedAt: NOW.toISOString(),
          summaryText: "Equity investment is available.",
          requiresRepayment: true,
          isDilutive: true,
        },
      ]),
    );
    expect(parsed[0]?.summaryText).toBe("Equity investment is available.");
    expect(parsed[0]?.requiresRepayment).toBe(true);
    expect(parsed[0]?.isDilutive).toBe(true);
  });

  it("drops malformed records, duplicate ids and invalid dates", () => {
    const parsed = parseSavedGrants(
      JSON.stringify([
        { id: "a", title: "A", funder: "F", savedAt: NOW.toISOString(), deadline: "2026-02-30" },
        { id: "a", title: "Duplicate", funder: "F", savedAt: NOW.toISOString() },
        { id: "b", title: "", funder: "F", savedAt: NOW.toISOString() },
        { id: "c", title: "C", funder: "F", savedAt: "not a date" },
        { id: "d", title: "D", funder: "F", savedAt: NOW.toISOString(), url: "javascript:1" },
      ]),
    );
    expect(parsed.map((grant) => grant.id)).toEqual(["a", "d"]);
    expect(parsed[0]!.deadline).toBeUndefined();
    expect(parsed[1]!.url).toBeUndefined();
  });
});

describe("storage", () => {
  it("round-trips a scoped list", () => {
    const store = memoryStorage();
    const grant: SavedGrant = {
      id: "g-1",
      title: "Grant",
      funder: "Funder",
      savedAt: NOW.toISOString(),
      requiredDocuments: ["Business plan", "Copy of the lease"],
    };
    expect(saveSavedGrants([grant], { scope: "user-1", store })).toBe(true);
    expect(store.data[savedGrantsStorageKey("user-1")]).toContain("g-1");
    expect(loadSavedGrants({ scope: "user-1", store })).toEqual([grant]);
    expect(loadSavedGrants({ scope: "user-2", store })).toEqual([]);
  });

  it("survives a blocked storage", () => {
    const store = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadSavedGrants({ store })).toEqual([]);
    expect(saveSavedGrants([], { store })).toBe(false);
  });
});

describe("saved grant documents", () => {
  it("keeps the grant page's documents and removes repeats", () => {
    const saved = savedGrantFrom(
      {
        id: "g-docs",
        title: "Facade Grant",
        funder: "City",
        requiredDocuments: ["Business plan", "Copy of the lease", "Business plan"],
      },
      NOW,
    );
    expect(saved?.requiredDocuments).toEqual(["Business plan", "Copy of the lease"]);
  });
});

describe("removeSavedGrant", () => {
  it("removes only the named record", () => {
    const grants = [
      { id: "a", title: "A", funder: "", savedAt: NOW.toISOString() },
      { id: "b", title: "B", funder: "", savedAt: NOW.toISOString() },
    ];
    expect(removeSavedGrant(grants, "a").map((grant) => grant.id)).toEqual(["b"]);
  });
});
