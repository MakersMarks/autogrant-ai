import { describe, expect, it } from "vitest";
import { extractBusinessSemanticProfile } from "@/lib/grants/business-semantic-profile";
import { dsipTopicToUnifiedGrant } from "@/lib/grants-gov/dsip-search.server";
import {
  explainGrantFitForListing,
  formatScoutMatch,
  scoutMatchesFromListings,
  type SemanticScoutListing,
} from "@/lib/grants/semantic-scout";
import {
  costShareObligation,
  goNoGoDecision,
  step2ListingFromGrant,
} from "@/lib/grants/step2-verdict";
import type { GrantScore } from "@/lib/grants-gov/scoring";

const AI_STORY =
  "We build AI software that helps small businesses automate grant paperwork. We serve other businesses, work fully online, and need funding for software R&D and technical hiring.";

const aiInput = {
  story: AI_STORY,
  industry: "Software",
  fundingPurpose: "Product development",
};

function listing(
  overrides: Partial<SemanticScoutListing> & { id: string; title: string },
): SemanticScoutListing {
  return {
    funder: "Test Funder",
    summary: "Small business grant.",
    deadline: "2027-03-01",
    url: "https://example.org/grant",
    source: "AutoGrant directory",
    eligibility: ["for_profit"],
    ...overrides,
  };
}

const SOFTWARE_GRANTS: SemanticScoutListing[] = [
  listing({
    id: "ai-software-rnd",
    title: "AI Software R&D Grant",
    summary:
      "Non-dilutive funding for small businesses developing artificial intelligence software, workflow automation, and SaaS products.",
    awardCeiling: 75000,
    source: "Grants.gov",
  }),
  listing({
    id: "galaxy-growth",
    title: "Small Business Growth Grant",
    summary: "Unrestricted working capital for small business growth. No cost share.",
    awardCeiling: 3750,
    source: "Foundation",
  }),
  listing({
    id: "salon-booth",
    title: "Salon Booth Rental and Cosmetology Chair Grant",
    summary: "Small business grants for salon suites and esthetician licenses.",
    source: "State",
  }),
  listing({
    id: "farm-irrigation",
    title: "Farm Irrigation and Livestock Fencing Grant",
    summary: "Small business cost-share for agricultural irrigation and crop seed.",
    source: "State",
  }),
  listing({
    id: "restaurant-kitchen",
    title: "Restaurant Commercial Kitchen Equipment Grant",
    summary: "Small business grants for grease traps, catering permits, and kitchen equipment.",
    source: "Local",
  }),
  listing({
    id: "diesel-lift",
    title: "Diesel Mechanic Vehicle Lift Grant",
    summary:
      "Small business grant for automotive repair shops and diesel engine emissions testing.",
    source: "State",
  }),
  listing({
    id: "clinical-trial",
    title: "Clinical Drug Trial and Patient Clinic Grant",
    summary: "Small business grant for clinical trials and HIPAA clinic certifications.",
    source: "Federal",
  }),
  listing({
    id: "fisheries-boat",
    title: "Commercial Fishing Vessel and Maritime Fisheries Grant",
    summary: "Small business grant for boatyards, vessels, and aquaculture.",
    source: "State",
  }),
  listing({
    id: "construction-roofing",
    title: "Construction Contractor Roofing and Plumbing Grant",
    summary: "Small business equipment grant for building trades, HVAC, and general contractors.",
    source: "Local",
  }),
  listing({
    id: "daycare-classroom",
    title: "Daycare Childcare Licensing and Preschool Classroom Grant",
    summary: "Small business grant for licensed child care and early childhood programs.",
    source: "State",
  }),
  listing({
    id: "software-loan",
    title: "AI Software Business Loan",
    summary: "Repayable loan and line of credit for small business software companies.",
    source: "Federal",
  }),
];

describe("multi-source semantic scout", () => {
  it("prunes 100% of incompatible trades, non-dilutive loans, and ungrounded listings", () => {
    const matches = scoutMatchesFromListings(SOFTWARE_GRANTS, {
      profile: aiInput,
      entityType: "LLC / Corporation",
      lifecycleStage: "Established business",
      monthsInBusiness: 24,
      demographics: ["women_owned"],
      limit: 5,
    });
    const ids = matches.map((match) => match.id);

    expect(ids).toContain("ai-software-rnd");
    expect(ids).toContain("galaxy-growth");
    for (const rejected of [
      "salon-booth",
      "farm-irrigation",
      "restaurant-kitchen",
      "diesel-lift",
      "clinical-trial",
      "fisheries-boat",
      "construction-roofing",
      "daycare-classroom",
      "software-loan",
    ]) {
      expect(ids, rejected).not.toContain(rejected);
    }
    // Every match carries an exact source and a fit reason from the listing.
    for (const match of matches) {
      expect(match.source).toBeTruthy();
      expect(match.fitReason.length).toBeGreaterThan(10);
      expect(match.url).toBeTruthy();
    }
    const top = matches.find((match) => match.id === "ai-software-rnd")!;
    expect(top.fitReason).toMatch(/artificial intelligence|software|innovation/i);
    expect(formatScoutMatch(top, 0)).toContain("AI Software R&D Grant");
    expect(formatScoutMatch(top, 0)).toContain("$75,000");
    expect(formatScoutMatch(top, 0)).toContain("Grant ID: ai-software-rnd");
  });

  it("applies entity, stage, and trade gates from the profile without manual keywords", () => {
    const nonprofitGrant = listing({
      id: "nonprofit-only",
      title: "AI Software Nonprofit Innovation Grant",
      summary:
        "Applicants must be a registered 501(c)(3) nonprofit public charity. Only nonprofit organizations may apply. Funding for software development.",
    });
    const auditedGrant = listing({
      id: "audited-returns",
      title: "AI Software Growth Grant",
      summary:
        "Software development grant. Eligible businesses must provide 2 years of audited corporate tax returns.",
    });
    const revenueGrant = listing({
      id: "revenue-floor",
      title: "Technology Commercialization Grant",
      summary:
        "Artificial intelligence software grant. Businesses must show at least $100,000 in annual revenue.",
    });

    const llcEstablished = scoutMatchesFromListings([nonprofitGrant, auditedGrant, revenueGrant], {
      profile: aiInput,
      entityType: "Single-Member LLC",
      lifecycleStage: "Established business",
      monthsInBusiness: 24,
    });
    expect(llcEstablished.map((match) => match.id).sort()).toEqual([
      "audited-returns",
      "revenue-floor",
    ]);

    const preLaunch = scoutMatchesFromListings([auditedGrant, revenueGrant], {
      profile: aiInput,
      entityType: "LLC",
      lifecycleStage: "Idea / Pre-Launch",
      monthsInBusiness: 0,
    });
    expect(preLaunch).toEqual([]);

    const nonprofit = scoutMatchesFromListings([nonprofitGrant], {
      profile: aiInput,
      entityType: "501(c)(3) nonprofit",
      lifecycleStage: "Established business",
      monthsInBusiness: 24,
    });
    expect(nonprofit.map((match) => match.id)).toEqual(["nonprofit-only"]);
  });

  it("explains deterministic no-go and cost-share caution results", () => {
    const profile = extractBusinessSemanticProfile(aiInput);
    expect(profile.productType).toBe("software_digital");

    const farm = explainGrantFitForListing(
      listing({
        id: "ag",
        title: "Agricultural Food Production and Livestock Handling Grant",
        summary: "Grants for active agricultural food production and livestock handling.",
      }),
      { profile: aiInput, entityType: "LLC", lifecycleStage: "Established business" },
    );
    expect(farm.verdict).toBe("NO_GO");
    expect(farm.reason).toMatch(/Incompatible Trade/);

    const matchGrant = listing({
      id: "cash-match",
      title: "AI Software Commercialization Matching Grant",
      summary: "This federal program requires a 50% cost share for software development.",
      awardFloor: 20000,
      awardCeiling: 20000,
      costSharingRequired: true,
      costSharingPercentage: 50,
    });
    const obligation = costShareObligation(step2ListingFromGrant(matchGrant));
    expect(obligation.required).toBe(true);
    expect(obligation.cashAmount).toBe(10000);

    const score = {
      eligible: true,
      hardDisqualifiers: [],
      fitWarnings: [],
      fitScore: 80,
      vaultReadiness: { missing: [], reasons: [] },
    } as unknown as GrantScore;
    const decision = goNoGoDecision({
      listing: step2ListingFromGrant(matchGrant),
      score,
      cashMatchAvailable: 0,
    });
    expect(decision.verdict).toBe("CAUTION");
    expect(decision.cautions.join(" ")).toContain("Caution: Requires $10,000 cash match");
    expect(decision.costShare.cashAmount).toBe(10000);

    const explain = explainGrantFitForListing(matchGrant, {
      profile: aiInput,
      entityType: "LLC",
      lifecycleStage: "Established business",
      cashMatchAvailable: 0,
    });
    expect(explain.verdict).toBe("CAUTION");
    expect(explain.reason).toContain("Caution: Requires $10,000 cash match");
  });

  it("maps an open DoD DSIP topic into a federal grant and skips closed topics", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    const open = dsipTopicToUnifiedGrant(
      {
        topicId: "123",
        topicCode: "A26-001",
        topicTitle: "AI Software for Automated Grant Compliance Reporting",
        topicStartDate: "2026-12-01",
        topicEndDate: "2027-01-15",
        topicStatus: "Open",
        program: "SBIR",
        component: "Army",
      },
      now,
    );
    expect(open?.id).toBe("dod-sbir-a26-001");
    expect(open?.grantTier).toBe("Federal");
    expect(open?.funderName).toContain("Department of Defense");
    expect(open?.summaryText).toContain("does not publish an award amount");

    const closed = dsipTopicToUnifiedGrant(
      {
        topicId: "124",
        topicCode: "A26-002",
        topicTitle: "Closed AI Software Topic for Testing",
        topicStartDate: "2026-01-01",
        topicEndDate: "2026-02-01",
        topicStatus: "Closed",
        program: "SBIR",
      },
      now,
    );
    expect(closed).toBeNull();
  });
});
