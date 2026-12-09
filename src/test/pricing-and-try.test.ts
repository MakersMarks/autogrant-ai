import { describe, expect, it } from "vitest";

import { PRICE_PLACEHOLDER, PRICING, monthlyPriceLabel, priceSummary } from "@/lib/pricing";
import { pickGrantsForBusiness, TRY_BUSINESSES, businessTypeFor } from "@/lib/marketing/try-business";

const grant = (title: string, summary = "", keywords: string[] = []) => ({
  title,
  summary_text: summary,
  funder_name: "Test funder",
  keywords,
});

describe("product price", () => {
  it("says the price is to be announced while the owner has not set one", () => {
    expect(PRICING.monthlyPriceUsd).toBeNull();
    expect(monthlyPriceLabel()).toBe(PRICE_PLACEHOLDER);
    expect(priceSummary()).toContain("Free during the open beta");
    expect(priceSummary()).toContain("price to be announced");
  });
});

describe("public business picker", () => {
  it("offers the salon pack first and marks the types with no pack", () => {
    expect(TRY_BUSINESSES[0]?.key).toBe("salon");
    expect(TRY_BUSINESSES[0]?.packIndustry).toBe("salon");
    expect(businessTypeFor("bakery").packIndustry).toBe("");
    expect(businessTypeFor("nope").key).toBe("salon");
  });

  it("narrows the real list to a business type when enough programs match", () => {
    const rows = [
      grant("Salon equipment grant", "for beauty shops"),
      grant("Barber shop growth fund", "", ["barber"]),
      grant("Beauty school microgrant", "cosmetology"),
      grant("Farm equipment grant", "tractor"),
    ];
    const result = pickGrantsForBusiness(rows, ["salon", "beauty", "barber"]);
    expect(result.narrowed).toBe(true);
    expect(result.rows.map((row) => row.title)).not.toContain("Farm equipment grant");
  });

  it("keeps the full list when too few programs name the business", () => {
    const rows = [grant("Salon grant"), grant("Farm grant"), grant("Retail grant")];
    const result = pickGrantsForBusiness(rows, ["salon"]);
    expect(result.narrowed).toBe(false);
    expect(result.rows).toHaveLength(3);
  });
});
