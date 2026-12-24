import { describe, expect, it } from "vitest";

import type { GrantScore } from "@/lib/grants-gov/scoring";
import {
  classifyOpportunity,
  costShareObligation,
  effortTier,
  goNoGoDecision,
  step2ListingFromGrant,
  type GrantApplicationPreview,
} from "@/lib/grants/step2-verdict";

const baseListing = step2ListingFromGrant({
  id: "open-program",
  title: "Main Street Growth Grant",
  summaryText: "A grant for small businesses in Iowa.",
  prerequisites: ["Be a for-profit business."],
  awardFloor: 5000,
  awardCeiling: 5000,
  costSharingRequired: false,
  status: "open",
  grantTier: "Foundation",
  funderName: "Example Foundation",
  url: "https://example.org/grant",
});

function baseScore(overrides: Partial<GrantScore> = {}): GrantScore {
  return {
    eligible: true,
    vaultReadiness: {
      score: 100,
      readyDocuments: 0,
      totalDocuments: 0,
      missing: [],
      reasons: [],
    },
    personalLowCompetitionScore: null,
    lowCompetitionScore: null,
    lowCompetitionTier: "Insufficient data",
    dataConfidence: "Not estimable",
    whyLowCompetition: [],
    qualificationProof: [],
    historicalAwardRatePct: null,
    reportedOdds: {
      awardCount: null,
      applicantCount: null,
      historicalAwards: null,
      historicalApplications: null,
      oddsPercent: null,
      basis: "none",
      awardLabel: "Not published",
      oddsLabel: "Not published — funder does not state award and applicant counts",
    },
    competitionDataStatus: "insufficient data",
    competitionComponents: [],
    eligibilityReasons: [],
    hardDisqualifiers: [],
    fitWarnings: [],
    fitScore: 45,
    requiresSamWarning: false,
    fitBreakdown: {
      operatingStage: 15,
      awardAndMatchBurden: 10,
      demographicAndGeographicPriority: 5,
      eligibilityMatch: 5,
      vaultReadiness: 10,
    },
    ...overrides,
  };
}

describe("Step 2 cost share", () => {
  it("states a percentage match and dollar amount for a fixed award", () => {
    const listing = step2ListingFromGrant({
      id: "match-grant",
      title: "Match Grant",
      summaryText: "This program requires a 20% cost share.",
      costSharingRequired: true,
      awardFloor: 15000,
      awardCeiling: 15000,
    });
    const result = costShareObligation(listing);
    expect(result.required).toBe(true);
    expect(result.percentage).toBe(20);
    expect(result.cashAmount).toBe(3000);
    expect(result.label).toContain("$3,000");
    expect(result.label).toContain("$15,000");
  });

  it("says when the listing requires cost share but gives no percentage", () => {
    const listing = step2ListingFromGrant({
      id: "match-grant",
      title: "Match Grant",
      summaryText: "Matching funds are required for this program.",
      costSharingRequired: true,
    });
    const result = costShareObligation(listing);
    expect(result.required).toBe(true);
    expect(result.percentage).toBeNull();
    expect(result.label).toMatch(/does not state the percentage/i);
  });

  it("does not treat a listing with no cost share rule as required", () => {
    const listing = step2ListingFromGrant({
      id: "plain-grant",
      title: "Plain Grant",
      summaryText: "Small business grant.",
      costSharingRequired: false,
    });
    expect(costShareObligation(listing).status).toBe("not_required");
  });

  it("flags cost share stated in the listing when the saved flag is false", () => {
    const listing = step2ListingFromGrant({
      id: "stated-match-grant",
      title: "Stated Match Grant",
      summaryText: "Applicants must provide a 25% cost share.",
      costSharingRequired: false,
      awardFloor: 4000,
      awardCeiling: 4000,
    });
    const result = costShareObligation(listing);
    expect(result.required).toBe(true);
    expect(result.percentage).toBe(25);
    expect(result.cashAmount).toBe(1000);
  });
});

describe("Step 2 opportunity buckets", () => {
  it("keeps an open direct grant active", () => {
    expect(classifyOpportunity(baseListing, new Date("2026-12-20T12:00:00Z"))).toBe("active");
  });

  it("puts a future or closed program on the watchlist", () => {
    const future = step2ListingFromGrant({
      id: "future-grant",
      title: "Future Grant",
      status: "open",
      openDate: "2099-01-01",
      awardCeiling: 20000,
    });
    expect(classifyOpportunity(future, new Date("2026-12-20T12:00:00Z"))).toBe("watchlist");
    const decision = goNoGoDecision({ listing: future });
    expect(decision.canStartDraft).toBe(false);
    expect(decision.label).toBe("Not open now");
  });

  it("puts a resource directory page in the directory bucket", () => {
    const directory = step2ListingFromGrant({
      id: "resource-directory",
      title: "State Business Resource Directory",
      summaryText: "Links to programs and technical help.",
      directoryOnly: true,
      awardCeiling: 0,
    });
    expect(classifyOpportunity(directory)).toBe("directory");
    const decision = goNoGoDecision({ listing: directory });
    expect(decision.label).toBe("Resource directory — not a grant");
    expect(decision.canStartDraft).toBe(false);
  });
});

describe("Step 2 effort tier", () => {
  const preview = (
    prompts: number,
    readStatus: GrantApplicationPreview["readStatus"],
  ): GrantApplicationPreview => ({
    grantId: "open-program",
    readStatus,
    prompts: Array.from({ length: prompts }, (_, index) => ({
      question: `Question ${index + 1}?`,
    })),
    criteria: [],
    administrativeItems: [],
    notes: [],
  });

  it("labels a federal notice as complex", () => {
    const federal = step2ListingFromGrant({
      id: "federal-grant",
      title: "Federal Small Business Grant",
      grantTier: "Federal",
      awardCeiling: 5000,
    });
    expect(effortTier(federal, preview(2, "read")).tier).toBe("complex");
  });

  it("labels a notice with 1 to 3 short prompts as a microgrant", () => {
    expect(effortTier(baseListing, preview(2, "read")).tier).toBe("micro");
  });

  it("labels a long notice as complex", () => {
    expect(effortTier(baseListing, preview(10, "read")).tier).toBe("complex");
  });

  it("labels a standard program without a read notice as standard", () => {
    const standard = step2ListingFromGrant({
      ...baseListing,
      id: "standard-grant",
      awardFloor: 25000,
      awardCeiling: 50000,
    });
    expect(effortTier(standard, null).tier).toBe("standard");
  });
});

describe("Step 2 Go / No-Go decision", () => {
  it("returns Go for a strong open match", () => {
    const decision = goNoGoDecision({ listing: baseListing, score: baseScore() });
    expect(decision.verdict).toBe("GO");
    expect(decision.label).toBe("Go — high alignment");
    expect(decision.canStartDraft).toBe(true);
    expect(decision.cautions).toEqual([]);
  });

  it("returns No-Go with the exact blocking reason", () => {
    const decision = goNoGoDecision({
      listing: baseListing,
      score: baseScore({
        eligible: false,
        fitScore: 0,
        hardDisqualifiers: ["The program accepts nonprofits only; your entity is LLC."],
      }),
    });
    expect(decision.verdict).toBe("NO_GO");
    expect(decision.label).toBe("No-Go — blocked");
    expect(decision.blockers).toContain("The program accepts nonprofits only; your entity is LLC.");
    expect(decision.canStartDraft).toBe(false);
  });

  it("returns Caution when cost share or grant-specific Vault evidence is needed", () => {
    const listing = step2ListingFromGrant({
      ...baseListing,
      id: "cost-share-grant",
      costSharingRequired: true,
      costSharingPercentage: 20,
      awardFloor: 15000,
      awardCeiling: 15000,
    });
    const costDecision = goNoGoDecision({ listing, score: baseScore() });
    expect(costDecision.verdict).toBe("CAUTION");
    expect(costDecision.label).toBe("Caution — cost share required");
    expect(costDecision.canStartDraft).toBe(true);

    const vaultDecision = goNoGoDecision({
      listing: baseListing,
      score: baseScore({
        vaultReadiness: {
          score: 50,
          readyDocuments: 1,
          totalDocuments: 2,
          missing: ["w9"],
          reasons: ["Required Vault evidence is missing: W-9."],
        },
      }),
    });
    expect(vaultDecision.label).toBe("Caution — Vault evidence required");
  });

  it("returns Caution for a low alignment score", () => {
    const decision = goNoGoDecision({ listing: baseListing, score: baseScore({ fitScore: 20 }) });
    expect(decision.verdict).toBe("CAUTION");
    expect(decision.alignmentLabel).toContain("not odds of winning");
  });
});

describe("Step 2 notice URL", () => {
  it("prefers the funder notice page over an apply portal", () => {
    const listing = step2ListingFromGrant({
      id: "notice-first",
      title: "Notice first grant",
      guidelinesUrl: "https://funder.org/guidelines",
      sourceSolicitationUrl: "https://funder.org/solicitation",
      portalUrl: "https://portal.example.org/apply",
    });
    expect(listing.officialUrl).toBe("https://funder.org/guidelines");

    const solicitation = step2ListingFromGrant({
      id: "solicitation-first",
      title: "Solicitation grant",
      sourceSolicitationUrl: "https://funder.org/solicitation",
      portalUrl: "https://portal.example.org/apply",
    });
    expect(solicitation.officialUrl).toBe("https://funder.org/solicitation");
  });
});
