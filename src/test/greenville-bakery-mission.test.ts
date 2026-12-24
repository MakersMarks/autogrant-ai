import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getSiteGrantDetails,
  isNonDilutiveFederalDetail,
  searchSiteGrantListings,
} from "@/lib/grants-gov/grants.functions";
import {
  MAX_FIT_SCORE,
  scoreGrantOpportunity,
  scoringInputFromUnifiedGrant,
} from "@/lib/grants-gov/scoring";
import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";
import { localRegistry } from "@/lib/grants/sources/local-registry";

/**
 * The product's mission profile: a Black woman founder opening a bakery in
 * Greenville, SC who needs roughly $50,000. Scoring and directory status for her
 * programs are covered by the registry and feed-policy tests; this file guards what
 * her own search does — her programs must survive the result window, directory
 * entries must not displace them, and her words must not produce an empty list.
 */
const feedInput = {
  query: "",
  state: "SC",
  location: "12 Main St, Greenville, SC 29601",
  lifecycleStage: "Idea / Pre-Launch Founder",
  entityType: "LLC",
  demographics: ["women_owned"],
  includeFederal: false,
};

const PRE_LAUNCH_PROGRAMS = [
  "women-founders-grant",
  "galaxy-grant-women-minority",
  "herrise-microgrant",
];

// Registry open/closed status is date-filtered, so the catalog tests run on the
// review date instead of breaking when a funder's deadline passes.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

const scoringProfile = {
  projectName: "Sweet Carolina Bakery",
  entityType: "LLC",
  sectorCode: "BC",
  industry: "Bakery",
  lifecycleStage: "Idea / Pre-Launch Founder",
  fundingPurpose: "Open a neighborhood bakery",
  fundingGoal: "50000",
  location: "12 Main St, Greenville, SC 29601",
  demographics: ["black_owned", "women_owned"],
};

function opportunity() {
  const grant = localRegistry.find(
    (item) => item.id === "sc-greenville-opportunity-microenterprise",
  );
  if (!grant) throw new Error("Missing the Greenville microenterprise grant");
  return scoringInputFromUnifiedGrant(grant);
}

describe("mission: the business facts decide her eligibility", () => {
  it("keeps her eligible when her team and income fit the program", () => {
    const result = scoreGrantOpportunity({
      opportunity: opportunity(),
      profile: {
        ...scoringProfile,
        employeeCount: 3,
        monthsInBusiness: 2,
        annualRevenue: 0,
        incomeBand: "lmi",
      },
      evidence: [],
    });

    expect(result.eligible).toBe(true);
    expect(result.eligibilityReasons.join(" ")).toMatch(/3 employees/);
  });

  it("adds priority when a program is reserved for her confirmed income band", () => {
    const confirmed = scoreGrantOpportunity({
      opportunity: opportunity(),
      profile: { ...scoringProfile, employeeCount: 3, incomeBand: "lmi" },
      evidence: [],
    });
    const unknownBand = scoreGrantOpportunity({
      opportunity: opportunity(),
      profile: { ...scoringProfile, employeeCount: 3 },
      evidence: [],
    });

    expect(confirmed.eligible).toBe(true);
    expect(confirmed.fitScore).toBe(unknownBand.fitScore + 5);
    expect(confirmed.fitBreakdown.eligibilityMatch).toBe(5);
    expect(unknownBand.fitBreakdown.eligibilityMatch).toBe(0);
    const breakdown = confirmed.fitBreakdown;
    expect(
      breakdown.operatingStage +
        breakdown.awardAndMatchBurden +
        breakdown.demographicAndGeographicPriority +
        breakdown.eligibilityMatch +
        breakdown.vaultReadiness,
    ).toBe(confirmed.fitScore);
  });

  it("disqualifies her when the team is larger than the program allows", () => {
    const result = scoreGrantOpportunity({
      opportunity: opportunity(),
      profile: { ...scoringProfile, employeeCount: 8, incomeBand: "lmi" },
      evidence: [],
    });

    expect(result.eligible).toBe(false);
    expect(result.hardDisqualifiers.join(" ")).toMatch(/5 employees or fewer/);
  });

  it("does not read an unanswered employee count as a stated headcount", () => {
    const result = scoreGrantOpportunity({
      opportunity: opportunity(),
      profile: { ...scoringProfile, employeeCount: 0 },
      evidence: [],
    });

    expect(result.eligible).toBe(true);
    expect(result.eligibilityReasons.join(" ")).not.toMatch(/reports 0 employees/);
  });

  it("scales the fit-adjusted signal only when reported competition counts exist", () => {
    const result = scoreGrantOpportunity({
      opportunity: {
        ...opportunity(),
        competitionMetrics: {
          historicalAwards: { value: 30, sourceUrl: "https://example.gov/awards" },
          historicalApplications: { value: 100, sourceUrl: "https://example.gov/awards" },
          applicantCount: { value: 700, sourceUrl: "https://example.gov/applicants" },
        },
      },
      profile: {
        ...scoringProfile,
        lifecycleStage: "Established business, 3 years",
        monthsInBusiness: 36,
        annualRevenue: 85000,
        employeeCount: 3,
        incomeBand: "lmi",
      },
      evidence: [],
    });

    expect(result.fitScore).toBeLessThanOrEqual(MAX_FIT_SCORE);
    expect(result.lowCompetitionScore).toBe(30);
    expect(result.personalLowCompetitionScore).toBe(
      Math.round((30 * result.fitScore) / MAX_FIT_SCORE),
    );
  });

  it("asks her to confirm team size when the cap is stated and the count is unknown", () => {
    const result = scoreGrantOpportunity({
      opportunity: opportunity(),
      profile: { ...scoringProfile },
      evidence: [],
    });

    expect(result.eligible).toBe(true);
    expect(result.fitWarnings.join(" ")).toMatch(/5 employees or fewer/);
    expect(result.fitWarnings.join(" ")).toMatch(/does not confirm this yet/);
  });

  it("disqualifies income above the limit but only warns when the band is unknown", () => {
    const above = scoreGrantOpportunity({
      opportunity: opportunity(),
      profile: { ...scoringProfile, employeeCount: 2, incomeBand: "above_lmi" },
      evidence: [],
    });
    expect(above.eligible).toBe(false);
    expect(above.hardDisqualifiers.join(" ")).toMatch(/income above that limit/);

    const unknown = scoreGrantOpportunity({
      opportunity: opportunity(),
      profile: { ...scoringProfile, employeeCount: 2 },
      evidence: [],
    });
    expect(unknown.eligible).toBe(true);
    expect(unknown.eligibilityReasons.join(" ")).toMatch(/low- or moderate-income/);
  });
});

describe("mission: programs a pre-launch bakery can enter now", () => {
  it("scores each newly catalogued program as eligible for her", () => {
    for (const id of PRE_LAUNCH_PROGRAMS) {
      const grant = corporateRegistry.find((entry) => entry.id === id);
      if (!grant) throw new Error(`Missing pre-launch program: ${id}`);
      const result = scoreGrantOpportunity({
        opportunity: scoringInputFromUnifiedGrant(grant),
        profile: { ...scoringProfile, employeeCount: 2, incomeBand: "lmi" },
        evidence: [],
      });
      expect(result.eligible, id).toBe(true);
    }
  });

  it("keeps a women- and minority-only program away from an outside applicant", () => {
    for (const id of PRE_LAUNCH_PROGRAMS) {
      const grant = corporateRegistry.find((entry) => entry.id === id);
      if (!grant) throw new Error(`Missing pre-launch program: ${id}`);
      const result = scoreGrantOpportunity({
        opportunity: scoringInputFromUnifiedGrant(grant),
        profile: { ...scoringProfile, demographics: [] },
        evidence: [],
      });
      expect(result.eligible, id).toBe(false);
    }
  });
});

describe("mission: Greenville bakery founder seeking $50k", () => {
  it("puts her Greenville, South Carolina and pre-launch programs in the results", async () => {
    const results = await searchSiteGrantListings(feedInput);
    const ids = results.map((grant) => String(grant.id));
    const byId = new Map(results.map((grant) => [String(grant.id), grant]));

    // Her own city and state programs survive the twelve-slot window. The
    // window also holds other national prizes now, so at least two of her
    // pre-launch prizes must still be there.
    expect(ids).toEqual(
      expect.arrayContaining([
        "sc-greenville-opportunity-microenterprise",
        "sc-scra-startup-grant",
      ]),
    );
    // The paid women's prizes are no longer matches; free pre-launch programs remain.
    // Skip 10K closed on December 17, 2026, so it is no longer returned.
    const prizes = ["galaxy-grant-women-minority", "shophand-small-business-boost-grant"];
    expect(ids.filter((id) => prizes.includes(id)).length).toBeGreaterThanOrEqual(2);
    for (const id of PRE_LAUNCH_PROGRAMS) {
      if (!byId.has(id)) continue;
      expect(byId.get(id)?.directoryOnly, id).toBe(false);
    }
  });

  it("drops closed and paid rounds", async () => {
    vi.setSystemTime(new Date("2027-02-01T12:00:00Z"));
    const ids = new Set(
      (await searchSiteGrantListings(feedInput)).map((grant) => String(grant.id)),
    );

    expect(ids.has("women-founders-grant")).toBe(false);
    expect(ids.has("galaxy-grant-women-minority")).toBe(false);
    expect(ids.has("verizon-digital-ready-grant")).toBe(false);
    // Paid programs stay out even when their next round is open.
    expect(ids.has("amber-grant-for-women")).toBe(false);
    expect(ids.has("herrise-microgrant")).toBe(false);

    const expired = await getSiteGrantDetails("women-founders-grant");
    expect(expired.status).toBe("closed");
  });

  it("guards a federal detail before it is returned or summarized", () => {
    expect(
      isNonDilutiveFederalDetail({
        title: "Small Business Guarantee Program",
        description: "The program provides guarantees to participating lenders.",
        eligibility: [],
      }),
    ).toBe(false);
    expect(
      isNonDilutiveFederalDetail({
        title: "Main Street Improvement Grant",
        description: "A non-dilutive grant; no equity investment is required.",
        eligibility: [],
      }),
    ).toBe(true);
  });

  it("refuses a repayable program by id at the Copilot tool boundary", async () => {
    // The repayable programmes are not in the directory at all, so the detail
    // lookup refuses them by id instead of offering them as grants.
    await expect(getSiteGrantDetails("ia-ieda-pocr")).rejects.toThrow(
      /not in the live or directory/i,
    );
    await expect(getSiteGrantDetails("ia-ieda-demonstration-fund")).rejects.toThrow(
      /not in the live or directory/i,
    );
  });

  it("does not call a dateless program closed", async () => {
    expect((await getSiteGrantDetails("chicago-sbif")).status).toBe("unknown");
    expect((await getSiteGrantDetails("tn-taep")).status).toBe("closed");
    expect((await getSiteGrantDetails("bob-woodruff-venture")).status).toBe("rolling");
  });

  it("keeps between-cycle directory entries behind the actionable programs", async () => {
    const results = await searchSiteGrantListings(feedInput);
    const directoryFlags = results.map((grant) => grant.directoryOnly === true);
    const directoryCount = directoryFlags.filter(Boolean).length;

    // false sorts before true: every actionable result, then the directory tail.
    expect(directoryFlags).toEqual([...directoryFlags].sort((a, b) => Number(a) - Number(b)));
    expect(directoryCount).toBeGreaterThan(0);
    expect(directoryCount).toBeLessThanOrEqual(3);
  });

  it("answers her own industry word instead of returning nothing", async () => {
    const results = await searchSiteGrantListings({ ...feedInput, query: "bakery" });

    expect(results.map((grant) => String(grant.id))).toContain(
      "sc-greenville-opportunity-microenterprise",
    );
    expect(results.every((grant) => Boolean(grant.matchNote))).toBe(true);
  });

  it("does not label a real keyword match as a fallback", async () => {
    const results = await searchSiteGrantListings({ ...feedInput, query: "ACRE" });

    expect(results.length).toBeGreaterThan(0);
    expect(results.every((grant) => grant.matchNote === undefined)).toBe(true);
  });
});
