import { describe, expect, it } from "vitest";

import {
  PREVIEW_BUSINESSES,
  OTHER_BUSINESS_KEY,
  sortedBusinessOptions,
} from "@/lib/grants/preview-fit";
import {
  GENERAL_PACK_KEY,
  STARTER_PACKS,
  resolveStarterPack,
  starterPackFor,
} from "@/lib/prices/starter-packs";

const TRADE_KEYS = PREVIEW_BUSINESSES.map((type) => type.key);

describe("starter packs", () => {
  it("gives every trade in the directory its own pack", () => {
    for (const key of TRADE_KEYS) {
      const pack = starterPackFor(key);
      expect(pack.key).toBe(key);
      expect(pack.lines.length).toBeGreaterThanOrEqual(5);
    }
    // One pack per trade, and no trade without a pack.
    expect(STARTER_PACKS).toHaveLength(TRADE_KEYS.length);
  });

  it("never hands another trade's pack to an unknown pick", () => {
    expect(starterPackFor("no-such-trade").key).toBe(GENERAL_PACK_KEY);
    expect(resolveStarterPack({ business: "no-such-trade" }).pack.key).toBe(GENERAL_PACK_KEY);
    expect(starterPackFor("retail").lines[0]!.label).not.toBe(
      starterPackFor("salon").lines[0]!.label,
    );
  });

  it("finds the trade pack from a plain profile industry name", () => {
    const auto = resolveStarterPack({ industry: "auto repair" });
    expect(auto.matched).toBe(true);
    expect(auto.pack.key).toBe("auto");
    expect(auto.pack.label).toBe("Auto repair or detailing");

    const unknown = resolveStarterPack({ industry: "balloon sculpture" });
    expect(unknown.matched).toBe(false);
    expect(unknown.pack.key).toBe(GENERAL_PACK_KEY);
  });

  it("keeps the salon pack on its real saved prices", () => {
    const labels = starterPackFor("salon").lines.map((line) => line.label);
    expect(labels).toContain("Styling chair");
    expect(labels).toContain("Shampoo unit");
    expect(
      starterPackFor("salon").lines.find((line) => line.label === "Cutting cape")!.quantity,
    ).toBe(2);
  });

  it("reads the words typed in Other and uses that trade's pack", () => {
    const grooming = resolveStarterPack({
      business: OTHER_BUSINESS_KEY,
      words: "mobile dog grooming",
    });
    expect(grooming.matched).toBe(true);
    expect(grooming.pack.key).toBe("pets");

    const nails = resolveStarterPack({ business: OTHER_BUSINESS_KEY, words: "nail salon" });
    expect(nails.pack.key).toBe("salon");
  });

  it("falls back to the general pack, never a trade pack, for words no trade fits", () => {
    const odd = resolveStarterPack({
      business: OTHER_BUSINESS_KEY,
      words: "balloon sculpture studio",
    });
    expect(odd.matched).toBe(false);
    expect(odd.pack.key).toBe(GENERAL_PACK_KEY);

    const empty = resolveStarterPack({ business: OTHER_BUSINESS_KEY, words: "" });
    expect(empty.pack.key).toBe(GENERAL_PACK_KEY);
  });

  it("lists the trades in alphabetical order, with the general pick last", () => {
    const labels = sortedBusinessOptions().map((type) => type.label);
    expect(labels[0]).toBe("Artist, photographer or creative");
    expect(labels.at(-1)).toBe("Another small business");
    const named = labels.slice(0, -1);
    expect(named).toEqual([...named].sort((a, b) => a.localeCompare(b, "en")));
  });
});
