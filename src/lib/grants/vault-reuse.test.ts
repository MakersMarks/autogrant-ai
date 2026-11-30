import { describe, expect, it } from "vitest";
import { vaultReuseSummary } from "./vault-reuse";

const slots = [
  { key: "ein", name: "EIN Letter", required: true },
  { key: "tax_returns", name: "Tax Returns", required: true },
  { key: "business_plan", name: "Business Plan", required: false },
];

describe("vaultReuseSummary", () => {
  it("counts only required documents as ready", () => {
    expect(vaultReuseSummary([{ slot_key: "ein" }], slots)).toEqual({
      readyRequired: 1,
      requiredTotal: 2,
      missing: ["Tax Returns"],
    });
  });

  it("reports a complete core set", () => {
    expect(vaultReuseSummary([{ slot_key: "ein" }, { slot_key: "tax_returns" }], slots)).toEqual({
      readyRequired: 2,
      requiredTotal: 2,
      missing: [],
    });
  });

  it("ignores optional and unrelated documents", () => {
    expect(
      vaultReuseSummary([{ slot_key: "business_plan" }, { slot_key: "vendor_quote" }], slots),
    ).toEqual({
      readyRequired: 0,
      requiredTotal: 2,
      missing: ["EIN Letter", "Tax Returns"],
    });
  });
});
