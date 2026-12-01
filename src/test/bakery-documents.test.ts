import { describe, expect, it } from "vitest";

import { getIndustryDocumentRequirements } from "@/lib/compliance/industry-documents";
import { inferVaultSlotKey } from "@/lib/grants";

describe("bakery document support", () => {
  it("treats bakery, pastry, and dessert profiles as food businesses", () => {
    for (const industry of ["Bakery", "Baking", "Pastry shop", "Dessert studio"]) {
      const keys = getIndustryDocumentRequirements(industry, "LLC").map((item) => item.key);
      expect(keys, industry).toEqual(
        expect.arrayContaining([
          "health_permit",
          "servsafe",
          "business_license",
          "commissary_agreement",
          "menu_product_list",
          "insurance_certificate",
        ]),
      );
    }
  });

  it("does not add food permits to unrelated industries", () => {
    const keys = getIndustryDocumentRequirements("Software", "LLC").map((item) => item.key);

    expect(keys).not.toContain("health_permit");
    expect(keys).not.toContain("menu_product_list");
  });

  it("routes bakery startup files to the right Vault slots", () => {
    expect(inferVaultSlotKey("SC DHEC health permit.pdf")).toBe("health_permit");
    expect(inferVaultSlotKey("equipment quote - oven.pdf")).toBe("vendor_quote");
    expect(inferVaultSlotKey("market street lease.pdf")).toBe("lease_agreement");
    expect(inferVaultSlotKey("3-year financial projections.xlsx")).toBe("financial_projections");
    expect(inferVaultSlotKey("food liability insurance COI.pdf")).toBe("insurance_certificate");
    expect(inferVaultSlotKey("menu and pricing.pdf")).toBe("menu_product_list");
    expect(inferVaultSlotKey("personal financial statement.pdf")).toBe(
      "personal_financial_statement",
    );
  });
});
