import { describe, expect, it } from "vitest";
import {
  extractAwardOdds,
  normalizeStoredAwardOdds,
  previewReportedOdds,
  reportedAwardOdds,
} from "@/lib/grants/award-odds";
import { directoryPreviewPrograms, directoryPrograms } from "@/lib/grants/directory";
import { livePublicDirectoryRows, type SiteGrantDbRow } from "@/lib/grants/live-public-directory";
import { scoreGrantOpportunity, scoringInputFromUnifiedGrant } from "@/lib/grants-gov/scoring";
import { buildPortalScanSiteGrantRows } from "@/lib/grants/portal-site-scan";
import { mapSiteGrantToUnified, type SiteGrantRow } from "@/lib/grants/site-grant-mapping";

const TODAY = "2026-12-22";

function siteRow(overrides: Record<string, unknown>): SiteGrantDbRow {
  return {
    id: "row-1",
    title: "Main Street Storefront Grant",
    funder: "City of Example",
    funder_name: "City of Example",
    funder_type: "government",
    pool_tier: "state_territory",
    grant_tier: "Local",
    amount_max: 20000,
    close_date: "2027-03-01",
    is_rolling: false,
    status: "open",
    is_free_to_apply: true,
    directory_only: false,
    eligible_entity_types: ["for_profit"],
    eligible_states: ["IA"],
    geographic_scope: { level: "state_specific", allowedStates: ["IA"] },
    direct_apply_url: "https://example.org/apply",
    official_application_url: "https://example.org/apply",
    summary_text: "Small business owners can apply for storefront repairs and signs.",
    prerequisites: [],
    last_synced_at: "2026-12-21T08:00:00Z",
    ...overrides,
  } as unknown as SiteGrantDbRow;
}

describe("award count extraction", () => {
  it("reads award counts from common funder wording", () => {
    expect(extractAwardOdds("Three $500 grants, one in each of three categories.")).toEqual({
      awardCount: 3,
    });
    expect(extractAwardOdds("We offer 10 awards of $5,000.")).toEqual({ awardCount: 10 });
    expect(extractAwardOdds("$5,000 awards to 20 businesses.")).toEqual({ awardCount: 20 });
    expect(extractAwardOdds("The program will fund 15 small businesses.")).toEqual({
      awardCount: 15,
    });
    expect(extractAwardOdds("Number of awards: 8")).toEqual({ awardCount: 8 });
    expect(extractAwardOdds("Expected awards: 21")).toEqual({ awardCount: 21 });
    expect(extractAwardOdds("Up to 25 grants are available.")).toEqual({ awardCount: 25 });
    expect(extractAwardOdds("Twenty-five grants of $1,000 each.")).toEqual({ awardCount: 25 });
    expect(extractAwardOdds("10 businesses will receive a grant.")).toEqual({ awardCount: 10 });
    expect(
      extractAwardOdds("Four $10,000 grants and one $25,000 grant to for-profit businesses."),
    ).toEqual({ awardCount: 5 });
    expect(
      extractAwardOdds(
        "WomensNet awards three $15,000 grants every month plus three $75,000 year-end grants.",
      ),
    ).toEqual({ awardCount: 3 });
  });

  it("does not read award amounts, fees, dates or per-business limits as award counts", () => {
    expect(extractAwardOdds("$5,000 awards are available.").awardCount).toBeUndefined();
    expect(
      extractAwardOdds("Pilot-year grants of $25,000, $15,000, and $10,000.").awardCount,
    ).toBeUndefined();
    expect(extractAwardOdds("A $15 application fee applies.").awardCount).toBeUndefined();
    expect(extractAwardOdds("Applications close January 10, 2027.").awardCount).toBeUndefined();
    expect(extractAwardOdds("One in each of three categories.").awardCount).toBeUndefined();
    expect(extractAwardOdds("Five employees or fewer.").awardCount).toBeUndefined();
    expect(extractAwardOdds("Two grants per business.").awardCount).toBeUndefined();
    expect(extractAwardOdds("One grant per business.").awardCount).toBeUndefined();
    expect(
      extractAwardOdds("The January 2025 awards totaled $14 million.").awardCount,
    ).toBeUndefined();
    expect(
      extractAwardOdds("The county postponed every 2026 grant cycle.").awardCount,
    ).toBeUndefined();
    expect(
      extractAwardOdds("We have funded 200 businesses since 2020.").awardCount,
    ).toBeUndefined();
    expect(extractAwardOdds("We funded 15 small businesses last year.").awardCount).toBeUndefined();
    expect(
      extractAwardOdds("Last year, we gave 10 grants to small businesses.").awardCount,
    ).toBeUndefined();
    expect(
      extractAwardOdds("We awarded 5 grants and 10 grants since 2020.").awardCount,
    ).toBeUndefined();
    expect(
      extractAwardOdds("Over the past five years, we awarded 200 grants.").awardCount,
    ).toBeUndefined();
    expect(
      extractAwardOdds("In the last five years, we made 100 grants.").awardCount,
    ).toBeUndefined();
    expect(
      extractAwardOdds("During the past ten years we gave 50 grants.").awardCount,
    ).toBeUndefined();
    expect(
      extractAwardOdds("Each business may receive up to 5 grants.").awardCount,
    ).toBeUndefined();
    expect(extractAwardOdds("Awards are limited to 5 per business.").awardCount).toBeUndefined();
    expect(extractAwardOdds("A business may apply for up to 3 grants.").awardCount).toBeUndefined();
    expect(extractAwardOdds("Businesses can receive up to 5 grants.").awardCount).toBeUndefined();
    expect(
      extractAwardOdds("The funder will make up to 10 grants, one per business.").awardCount,
    ).toBe(10);
    expect(
      extractAwardOdds("We awarded 10 grants in 2026.", { today: "2026-12-22" }).awardCount,
    ).toBe(10);
    expect(
      extractAwardOdds("We awarded 10 grants in 2025.", { today: "2026-12-22" }).awardCount,
    ).toBeUndefined();
    expect(
      extractAwardOdds("In 2024, we gave 10 grants.", { today: "2026-12-22" }).awardCount,
    ).toBeUndefined();
  });
});

describe("applicant count extraction", () => {
  it("reads stated applicant or application totals", () => {
    expect(extractAwardOdds("We received 300 applications and made 20 awards.")).toEqual({
      awardCount: 20,
      applicantCount: 300,
    });
    expect(extractAwardOdds("Selected from 1,200 applicants.")).toEqual({ applicantCount: 1200 });
    expect(extractAwardOdds("About 300 applicants applied last year.")).toEqual({
      applicantCount: 300,
    });
    expect(extractAwardOdds("Applications: 250")).toEqual({ applicantCount: 250 });
    expect(extractAwardOdds("300 businesses applied for the program.")).toEqual({
      applicantCount: 300,
    });
    expect(extractAwardOdds("The funder reports 200 applications.")).toEqual({
      applicantCount: 200,
    });
    expect(extractAwardOdds("Applications were received from 300 businesses.")).toEqual({
      applicantCount: 300,
    });
    expect(
      extractAwardOdds("The funder awarded 20 grants last year and will award 10 this year."),
    ).toEqual({ awardCount: 10 });
    expect(extractAwardOdds("We make 8 awards and received 200 applications last year.")).toEqual({
      awardCount: 8,
      applicantCount: 200,
    });
    expect(extractAwardOdds("We receive 400 applications each year.")).toEqual({
      applicantCount: 400,
    });
    expect(
      extractAwardOdds("We award 5 grants per cycle and get 100 applications per cycle."),
    ).toEqual({ awardCount: 5, applicantCount: 100 });
  });

  it("does not read fees, dates, ratios or per-business limits as applicant counts", () => {
    expect(extractAwardOdds("Applications close January 10, 2027.").applicantCount).toBeUndefined();
    expect(extractAwardOdds("A $15 application fee applies.").applicantCount).toBeUndefined();
    expect(extractAwardOdds("One in four applicants wins.").applicantCount).toBeUndefined();
    expect(extractAwardOdds("Two applications per business.").applicantCount).toBeUndefined();
    expect(
      extractAwardOdds("Applicants may have up to 200 employees.").applicantCount,
    ).toBeUndefined();
    expect(extractAwardOdds("2027 applications open in January.").applicantCount).toBeUndefined();
    expect(extractAwardOdds("One application per business.").applicantCount).toBeUndefined();
  });
});

describe("reported odds", () => {
  it("computes a share only when both reported counts exist", () => {
    const odds = reportedAwardOdds({ awardCount: 3, applicantCount: 200 });
    expect(odds.basis).toBe("reported");
    expect(odds.oddsPercent).toBe(1.5);
    expect(odds.awardLabel).toBe("3 awards");
    expect(odds.oddsLabel).toContain("1.5%");
    expect(odds.oddsLabel).toContain("3 awards / 200 applicants");
    expect(odds.oddsLabel).toContain("not a prediction");
  });

  it("prefers reported historical awards over historical applications", () => {
    const odds = reportedAwardOdds({
      awardCount: 5,
      applicantCount: 500,
      historicalAwards: 10,
      historicalApplications: 100,
    });
    expect(odds.basis).toBe("reported-history");
    expect(odds.oddsPercent).toBe(10);
    expect(odds.awardLabel).toBe("5 awards");
    expect(odds.oddsLabel).toContain("10%");
    expect(odds.oddsLabel).toContain("10 awards / 100 applications");
  });

  it("never invents an odds number from one missing count or zero", () => {
    const awardsOnly = reportedAwardOdds({ awardCount: 4 });
    expect(awardsOnly.oddsPercent).toBeNull();
    expect(awardsOnly.basis).toBe("insufficient");
    expect(awardsOnly.oddsLabel).toContain("applicant count not published");

    const applicantsOnly = reportedAwardOdds({ applicantCount: 120 });
    expect(applicantsOnly.oddsPercent).toBeNull();
    expect(applicantsOnly.basis).toBe("insufficient");
    expect(applicantsOnly.oddsLabel).toContain("award count not published");

    const zero = reportedAwardOdds({ awardCount: 5, applicantCount: 0 });
    expect(zero.oddsPercent).toBeNull();
    expect(zero.basis).toBe("insufficient");

    const none = reportedAwardOdds({});
    expect(none.oddsPercent).toBeNull();
    expect(none.basis).toBe("none");
    expect(none.awardLabel).toBe("Not published");
    expect(none.oddsLabel).toContain("does not state award and applicant counts");

    const historicalOnly = reportedAwardOdds({ historicalAwards: 50 });
    expect(historicalOnly.oddsPercent).toBeNull();
    expect(historicalOnly.basis).toBe("insufficient");
    expect(historicalOnly.awardLabel).toBe("50 awards reported historically");
    expect(historicalOnly.oddsLabel).toContain("historical counts need both");
  });

  it("caps the share at 100% when more awards than applicants are reported", () => {
    const odds = reportedAwardOdds({ awardCount: 20, applicantCount: 10 });
    expect(odds.oddsPercent).toBe(100);
  });
});

describe("award counts across directory, live and scoring", () => {
  it("reads the real Live Free and Greenville award counts and carries no invented odds", () => {
    const rows = directoryPreviewPrograms("2027-02-01");
    const liveFree = rows.find((row) => row.id === "live-free-business-alliance-grant");
    expect(liveFree?.award_count).toBe(3);
    const heroes = directoryPrograms.find(
      (program) => program.id === "hiring-our-heroes-small-business-grant",
    )!;
    expect(
      extractAwardOdds(
        [heroes.title, heroes.summaryText ?? "", ...(heroes.prerequisites ?? [])].join("\n"),
      ).awardCount,
    ).toBe(5);
    expect(previewReportedOdds(liveFree!).oddsPercent).toBeNull();
    expect(previewReportedOdds(liveFree!).oddsLabel).toContain("applicant count not published");
    const localRoots = rows.find((row) => row.id === "sc-greenville-local-roots");
    expect(localRoots?.award_count).toBe(3);
  });

  it("keeps stored scan counts and derives counts from older row text", () => {
    expect(normalizeStoredAwardOdds({ awardCount: 12, applicantCount: 400 })).toEqual({
      awardCount: 12,
      applicantCount: 400,
    });
    expect(normalizeStoredAwardOdds({ awardCount: -1, applicantCount: "many" })).toEqual({});
    const stored = livePublicDirectoryRows(
      [
        siteRow({
          geographic_scope: {
            level: "state_specific",
            allowedStates: ["IA"],
            competition: { awardCount: 12, applicantCount: 400 },
          },
          summary_text: "Small business grants.",
        }),
      ],
      TODAY,
    ).rows;
    expect(stored[0]?.award_count).toBe(12);
    expect(stored[0]?.applicant_count).toBe(400);
    expect(previewReportedOdds(stored[0]!).oddsPercent).toBe(3);
    const older = livePublicDirectoryRows(
      [
        siteRow({
          summary_text: "We make 8 awards and received 200 applications last year.",
        }),
      ],
      TODAY,
    ).rows;
    expect(older[0]?.award_count).toBe(8);
    expect(older[0]?.applicant_count).toBe(200);
    expect(previewReportedOdds(older[0]!).oddsPercent).toBe(4);
  });

  it("stores portal scan award and applicant counts under geographic_scope.competition", () => {
    const result = buildPortalScanSiteGrantRows({
      now: new Date("2026-12-21T12:00:00.000Z"),
      pages: [
        {
          url: "https://portal.example.com/grants/growth",
          title: "Small Business Growth Grant",
          heading: "Small Business Growth Grant",
          siteName: "Example Community Foundation",
          description: "",
          text: `Small Business Growth Grant
Offered by Example Community Foundation
Eligibility: For-profit small businesses located in Iowa may apply.
Awards range from $5,000 to $25,000.
The funder makes 8 awards and received 200 applications last year.
Applications are due March 15, 2027.
No application fee is required.`,
          fields: [],
        },
      ],
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.["geographic_scope"]).toMatchObject({
      competition: { awardCount: 8, applicantCount: 200 },
    });
    const mapped = mapSiteGrantToUnified(result.rows[0] as unknown as SiteGrantRow);
    expect(mapped.awardCount).toBe(8);
    expect(mapped.historicalApplicantCount).toBe(200);
  });

  it("scores reported odds separately without changing the low-competition score", () => {
    const grant = directoryPrograms.find(
      (program) => program.id === "live-free-business-alliance-grant",
    )!;
    const opportunity = scoringInputFromUnifiedGrant({
      ...grant,
      historicalApplicantCount: 200,
    });
    expect(opportunity.numberOfAwards).toBe(3);
    const profile = {
      projectName: "AutoGrant.ai",
      entityType: "Sole Proprietor / Creator",
      sectorCode: "BC",
      industry: "Software / SaaS",
      lifecycleStage: "Idea / Pre-Launch",
      fundingPurpose: "R&D / Prototype",
      fundingGoal: "5000",
      location: "Cedar Rapids, IA",
      demographics: [],
    };
    const score = scoreGrantOpportunity({ opportunity, profile, evidence: [] });
    expect(score.reportedOdds.oddsPercent).toBe(1.5);
    expect(score.reportedOdds.oddsLabel).toContain("3 awards / 200 applicants");
    expect(score.lowCompetitionScore).toBeNull();
  });
});
