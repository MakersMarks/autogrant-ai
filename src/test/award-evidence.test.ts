import { describe, expect, it } from "vitest";
import { amountsInAwardText, checkAwardEvidence, RECORDED_AWARDED_NOTE } from "@/lib/funding";

describe("award evidence", () => {
  it("reads the dollar figures out of the founder's own text", () => {
    expect(amountsInAwardText("We are pleased to award $12,500 for equipment.")).toEqual([12500]);
    expect(amountsInAwardText("Award: USD 5,000.00, paid in two parts")).toEqual([5000]);
  });

  it("matches when the typed amount appears in the award text", () => {
    const check = checkAwardEvidence(12500, "Grant amount: $12,500.00");
    expect(check.result).toBe("matches");
    expect(check.found).toEqual([12500]);
  });

  it("flags a different amount instead of accepting it silently", () => {
    expect(checkAwardEvidence(12500, "Grant amount: $2,500").result).toBe("differs");
  });

  it("says so when the text holds no figure", () => {
    expect(checkAwardEvidence(2500, "Congratulations, you were selected.").result).toBe(
      "not-found",
    );
  });

  it("calls a record with no document self-reported", () => {
    expect(checkAwardEvidence(2500, "  ").result).toBe("no-text");
  });

  it("never claims the funder confirmed the money", () => {
    expect(RECORDED_AWARDED_NOTE).toMatch(/never confirms the money with the funder/i);
  });
});
