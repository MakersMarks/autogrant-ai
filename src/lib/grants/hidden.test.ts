import { describe, expect, it } from "vitest";
import {
  HIDDEN_GRANTS_STORAGE_KEY,
  hiddenGrantIds,
  hiddenStorageKey,
  hideGrant,
  loadHiddenGrants,
  parseHiddenGrants,
  restoreGrant,
  saveHiddenGrants,
  setHiddenGrantFeedback,
  type HiddenGrant,
} from "./hidden";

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

const entry = (id: string, overrides: Partial<HiddenGrant> = {}): HiddenGrant => ({
  id,
  title: `Grant ${id}`,
  reason: "not_a_fit",
  at: "2026-11-30T12:00:00.000Z",
  ...overrides,
});

describe("parseHiddenGrants", () => {
  it("returns an empty list for missing or corrupt storage", () => {
    expect(parseHiddenGrants(null)).toEqual([]);
    expect(parseHiddenGrants("not json")).toEqual([]);
    expect(parseHiddenGrants("{}")).toEqual([]);
    expect(parseHiddenGrants('"hidden"')).toEqual([]);
  });

  it("drops entries without an id, title, known reason, or valid date", () => {
    const raw = JSON.stringify([
      { id: "ok", title: "Real grant", reason: "not_a_fit", at: "2026-11-30T12:00:00.000Z" },
      { id: "", title: "No id", reason: "not_a_fit", at: "2026-11-30T12:00:00.000Z" },
      { id: "no-title", title: "", reason: "not_a_fit", at: "2026-11-30T12:00:00.000Z" },
      { id: "bad-reason", title: "Bad reason", reason: "later", at: "2026-11-30T12:00:00.000Z" },
      { id: "bad-date", title: "Bad date", reason: "not_a_fit", at: "soon" },
    ]);
    expect(parseHiddenGrants(raw).map((grant) => grant.id)).toEqual(["ok"]);
  });

  it("keeps the first decision when an id appears twice", () => {
    const raw = JSON.stringify([entry("dup"), entry("dup", { reason: "already_applied" })]);
    const parsed = parseHiddenGrants(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.reason).toBe("not_a_fit");
  });

  it("caps long titles", () => {
    const raw = JSON.stringify([entry("long", { title: "x".repeat(400) })]);
    expect(parseHiddenGrants(raw)[0]?.title).toHaveLength(200);
  });

  it("keeps a valid feedback reason and drops an unknown one", () => {
    const raw = JSON.stringify([
      entry("with-reason", { feedback: "trade" }),
      entry("bad-reason", { feedback: "not_real" as never }),
    ]);
    const parsed = parseHiddenGrants(raw);
    expect(parsed[0]?.feedback).toBe("trade");
    expect(parsed[1]?.feedback).toBeUndefined();
  });
});

describe("storage round trip", () => {
  it("saves and loads decisions", () => {
    const store = memoryStorage();
    saveHiddenGrants([entry("a"), entry("b", { reason: "already_applied" })], { store });
    expect(store.data[HIDDEN_GRANTS_STORAGE_KEY]).toContain('"a"');
    expect(loadHiddenGrants({ store })).toHaveLength(2);
  });

  it("keeps each signed-in account separate", () => {
    const store = memoryStorage();
    saveHiddenGrants([entry("a")], { store, scope: "user-a" });

    expect(loadHiddenGrants({ store, scope: "user-a" })).toHaveLength(1);
    expect(loadHiddenGrants({ store, scope: "user-b" })).toEqual([]);
    expect(loadHiddenGrants({ store })).toEqual([]);
    expect(hiddenStorageKey("user-a")).not.toBe(hiddenStorageKey("user-b"));
    expect(hiddenStorageKey()).toBe(HIDDEN_GRANTS_STORAGE_KEY);
  });

  it("survives corrupt and blocked storage", () => {
    const corrupt = memoryStorage({ [HIDDEN_GRANTS_STORAGE_KEY]: "{oops" });
    expect(loadHiddenGrants({ store: corrupt })).toEqual([]);

    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadHiddenGrants({ store: blocked })).toEqual([]);
    expect(() => saveHiddenGrants([entry("a")], { store: blocked })).not.toThrow();
  });
});

describe("hideGrant and restoreGrant", () => {
  it("puts the newest decision first and replaces a previous one", () => {
    const first = hideGrant(
      [],
      { id: "a", title: "A" },
      "not_a_fit",
      new Date("2026-11-30T12:00:00Z"),
    );
    const second = hideGrant(
      first,
      { id: "b", title: "B" },
      "already_applied",
      new Date("2026-11-30T13:00:00Z"),
    );
    const replaced = hideGrant(
      second,
      { id: "a", title: "A" },
      "already_applied",
      new Date("2026-11-30T14:00:00Z"),
    );

    expect(replaced.map((grant) => grant.id)).toEqual(["a", "b"]);
    expect(replaced[0]?.reason).toBe("already_applied");
    expect(replaced[0]?.at).toBe("2026-11-30T14:00:00.000Z");
  });

  it("restores only the requested decision", () => {
    const grants = [entry("a"), entry("b")];
    expect(restoreGrant(grants, "a").map((grant) => grant.id)).toEqual(["b"]);
    expect(restoreGrant(grants, "missing")).toHaveLength(2);
  });

  it("builds a lookup set of hidden ids", () => {
    expect([...hiddenGrantIds([entry("a"), entry("b")])]).toEqual(["a", "b"]);
    expect(hiddenGrantIds([]).size).toBe(0);
  });

  it("adds feedback to an existing not-a-fit entry", () => {
    const grants = hideGrant([], { id: "a", title: "A" }, "not_a_fit");
    const updated = setHiddenGrantFeedback(grants, "a", "location");
    expect(updated[0]?.feedback).toBe("location");
    const applied = setHiddenGrantFeedback(
      hideGrant([], { id: "b", title: "B" }, "already_applied"),
      "b",
      "location",
    );
    expect(applied[0]?.feedback).toBeUndefined();
  });
});
