import { describe, expect, it } from "vitest";
import { indirectCostAtRate } from "@/lib/budget/indirect";

describe("indirectCostAtRate", () => {
  it("calculates a 10% de minimis amount on the MTDC base", () => {
    expect(indirectCostAtRate(120_000, 10)).toBe(12_000);
  });

  it("rounds to cents", () => {
    expect(indirectCostAtRate(12_345.67, 10)).toBe(1_234.57);
  });

  it("accepts zero and rejects negative or out-of-range inputs", () => {
    expect(indirectCostAtRate(0, 10)).toBe(0);
    expect(indirectCostAtRate(-1, 10)).toBeNull();
    expect(indirectCostAtRate(100, -1)).toBeNull();
    expect(indirectCostAtRate(100, 101)).toBeNull();
    expect(indirectCostAtRate(Number.NaN, 10)).toBeNull();
  });
});
