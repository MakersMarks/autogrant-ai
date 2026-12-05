import { describe, expect, it } from "vitest";
import { isResearchOnlyFederalListing } from "@/lib/grants/federal-relevance";

describe("federal relevance before eligibility", () => {
  it("hides research instruments that are technically open to for-profits", () => {
    // Titles taken from the live 31k-row ingest, all returned for an Iowa
    // for-profit because they list for-profit organizations as eligible.
    expect(
      isResearchOnlyFederalListing(
        "Management of HIV-Related Lung Disease and Cardiovascular Co-Morbidity (R34)",
      ),
    ).toBe(true);
    expect(isResearchOnlyFederalListing("Shared Instrumentation Grant Program (S10)")).toBe(true);
    expect(isResearchOnlyFederalListing("Rheumatic Diseases Research Core Centers (P30)")).toBe(
      true,
    );
  });

  it("never hides a small-business or commercial program", () => {
    expect(
      isResearchOnlyFederalListing(
        "Small Business Innovation Research (SBIR) Phase I",
        "Commercialization of a new instrument.",
      ),
    ).toBe(false);
    expect(
      isResearchOnlyFederalListing(
        "Manufacturing 4.0 Technology Investment",
        "Automation equipment for Iowa manufacturers.",
      ),
    ).toBe(false);
    expect(isResearchOnlyFederalListing("Career Academy Incentive Fund (CAIF)")).toBe(false);
  });

  it("does not treat an ordinary business grant as research", () => {
    expect(isResearchOnlyFederalListing("Downtown Davenport Entrepreneur Grant")).toBe(false);
    expect(isResearchOnlyFederalListing("")).toBe(false);
  });
});
