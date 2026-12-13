import { describe, expect, it } from "vitest";
import { unsupportedClaims } from "@/lib/drafting/claim-check";

const facts = [
  "Request: $18,000.",
  "We serve 40 families in Cedar Rapids, Iowa.",
  "Award year 2026.",
];

describe("Absolute claim check", () => {
  it("flags a claim that no supplied fact mentions", () => {
    const found = unsupportedClaims(
      "Cedar Rapids has few options. We are the only licensed child care provider on the west side.",
      facts,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.claim.toLowerCase()).toContain("the only");
    expect(found[0]?.sentence).toContain("west side");
    expect(found[0]?.reason).toContain("document");
  });

  it("accepts a claim the founder's own facts make", () => {
    const found = unsupportedClaims("We are the only licensed child care provider in the county.", [
      ...facts,
      "We are the only licensed child care provider in the county.",
    ]);
    expect(found).toEqual([]);
  });

  it("flags patent, certified and guarantee wording", () => {
    const found = unsupportedClaims(
      "Our patented tray is certified for food service. The system is guaranteed to cut waste.",
      facts,
    );
    expect(found.map((item) => item.claim.toLowerCase())).toEqual([
      expect.stringContaining("patented"),
      expect.stringContaining("certified"),
      expect.stringContaining("guaranteed"),
    ]);
  });

  it("does not flag an ordinary plan sentence", () => {
    expect(
      unsupportedClaims(
        "In the first year we will hire two cooks and serve 60 families each week.",
        facts,
      ),
    ).toEqual([]);
  });

  it("returns nothing when the writer had no facts", () => {
    expect(unsupportedClaims("We are the only provider.", [])).toEqual([]);
  });
});
