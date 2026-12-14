import { describe, expect, it } from "vitest";

import {
  diversifyFederalRows,
  federalAgencyName,
  isResearchOnlyFederalNotice,
  isUnusableFederalNotice,
  nationwideFederalRegion,
} from "@/lib/grants-gov/public-federal";

describe("public federal preview", () => {
  it("drops research and academic calls but keeps SBIR and STTR", () => {
    expect(isResearchOnlyFederalNotice("Genomic Variation and Function (UM1)")).toBe(true);
    expect(isResearchOnlyFederalNotice("Clinical Trial of a New Therapy")).toBe(true);
    expect(isResearchOnlyFederalNotice("Medical Scientist Training Program (MSTP)")).toBe(true);
    expect(isResearchOnlyFederalNotice("Notice of Intent to Award")).toBe(true);
    expect(isResearchOnlyFederalNotice("Small Business Innovation Research (SBIR)")).toBe(false);
    expect(isResearchOnlyFederalNotice("Small Business Technology Transfer (STTR)")).toBe(false);
    expect(isResearchOnlyFederalNotice("DOD Quantum Research Program")).toBe(false);
  });

  it("drops social-service and test notices that are not a business grant", () => {
    expect(isUnusableFederalNotice("Residential Services for Unaccompanied Alien Children")).toBe(
      true,
    );
    expect(isUnusableFederalNotice("IVV-FT-OPP-10172026141319")).toBe(true);
    expect(isUnusableFederalNotice("Agriculture Innovation Center Grant Program")).toBe(false);
  });

  it("treats an unstated federal scope as nationwide", () => {
    expect(nationwideFederalRegion({ scope: "unstated", states: [] })).toEqual({
      scope: "nationwide",
      states: [],
    });
    expect(nationwideFederalRegion({ scope: "state", states: ["IA"] })).toEqual({
      scope: "state",
      states: ["IA"],
    });
  });

  it("uses the agency from the search hit, not a person from the notice", () => {
    expect(federalAgencyName({ agency: "National Institutes of Health" }, null)).toBe(
      "National Institutes of Health",
    );
    expect(federalAgencyName({}, { agencyName: "Keisha Trent" })).toBe("Federal agency");
    expect(federalAgencyName({}, { agencyName: "Administration for Children and Families" })).toBe(
      "Administration for Children and Families",
    );
  });

  it("keeps at most two rows per agency, then fills the list", () => {
    const rows = [
      { funder_name: "A" },
      { funder_name: "A" },
      { funder_name: "A" },
      { funder_name: "B" },
      { funder_name: "C" },
      { funder_name: "D" },
    ];
    expect(diversifyFederalRows(rows, 4, 2).map((row) => row.funder_name)).toEqual([
      "A",
      "A",
      "B",
      "C",
    ]);
    expect(diversifyFederalRows(rows, 5, 2).map((row) => row.funder_name)).toEqual([
      "A",
      "A",
      "B",
      "C",
      "D",
    ]);
  });
});
