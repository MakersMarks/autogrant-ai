import { describe, expect, it } from "vitest";
import {
  isBusinessRelevantFederalListing,
  isNonCompetitiveFederalNotice,
  isResearchOnlyFederalListing,
} from "@/lib/grants/federal-relevance";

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

  it("drops a notice that says it is not a competition", () => {
    expect(
      isNonCompetitiveFederalNotice(
        "EWC 2012-1 Eskimo Walrus Commission",
        "The Service intends to award a single source Cooperative Agreement. This notice is not a request for proposals.",
      ),
    ).toBe(true);
    expect(isNonCompetitiveFederalNotice("Notice of Intent to Award", "A partner is named.")).toBe(
      true,
    );
    expect(isNonCompetitiveFederalNotice("Downtown Small Business Grant", "Open competition.")).toBe(
      false,
    );
  });

  it("keeps a business grant and drops a federal study for a software founder", () => {
    const profile = "software technology data SaaS";
    expect(
      isBusinessRelevantFederalListing(
        "EWC 2012-1 Eskimo Walrus Commission",
        "Single source cooperative agreement for Pacific walrus subsistence use.",
        profile,
      ),
    ).toBe(false);
    expect(
      isBusinessRelevantFederalListing(
        "Consultation to Develop Upper Colorado River Commission Pilot Projects",
        "Water conservation planning for the Upper Colorado River basin.",
        profile,
      ),
    ).toBe(false);
    expect(
      isBusinessRelevantFederalListing(
        "American Sign Language Program (ASLP)",
        "Provides the NYC experience to deaf and hard of hearing youth.",
        profile,
      ),
    ).toBe(false);
    expect(
      isBusinessRelevantFederalListing(
        "Small Business Innovation Research (SBIR) Phase I",
        "Commercialization of a new instrument for small business.",
        profile,
      ),
    ).toBe(true);
    expect(
      isBusinessRelevantFederalListing(
        "Software Development Grant",
        "For software companies building a new product.",
        profile,
      ),
    ).toBe(true);
  });
});
