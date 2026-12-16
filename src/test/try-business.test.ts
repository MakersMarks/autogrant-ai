import { describe, expect, it } from "vitest";

import {
  pickGrantsForBusiness,
  TRY_BUSINESSES,
  businessTypeFor,
} from "@/lib/marketing/try-business";

const grant = (title: string, summary = "", keywords: string[] = []) => ({
  title,
  summary_text: summary,
  funder_name: "Test funder",
  keywords,
});

describe("public business picker", () => {
  it("gives every type its own pack and never borrows the salon pack", () => {
    expect(TRY_BUSINESSES[0]?.key).toBe("salon");
    expect(TRY_BUSINESSES[0]?.packIndustry).toBe("salon");
    expect(businessTypeFor("bakery").packIndustry).toBe("bakery");
    expect(businessTypeFor("pets").packIndustry).toBe("pets");
    expect(businessTypeFor("nope").key).toBe("any");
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
