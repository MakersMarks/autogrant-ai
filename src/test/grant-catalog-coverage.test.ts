import { describe, expect, it } from "vitest";

import { grantAmountLabel } from "@/lib/grants/catalog-display";
import { grantMatchesLocation, grantMatchesState } from "@/lib/grants/geography";
import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";
import { localRegistry } from "@/lib/grants/sources/local-registry";
import { stateRegistry } from "@/lib/grants/sources/state-registry";

import { isActionableGrant, isFreeToEnter, isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import { scoreGrantOpportunity, scoringInputFromUnifiedGrant } from "@/lib/grants-gov/scoring";

const allGrants = [...stateRegistry, ...localRegistry, ...corporateRegistry];

describe("curated grant catalog", () => {
  it("uses unique ids so no listing silently shadows another", () => {
    const ids = allGrants.map((grant) => grant.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("only links to https application pages and keeps award ranges ordered", () => {
    for (const grant of allGrants) {
      expect(grant.directApplyUrl, grant.id).toMatch(/^https:\/\//);
      expect(grant.awardFloor, grant.id).toBeLessThanOrEqual(grant.awardCeiling);
    }
  });

  it("links each NAACP program to its own official page", () => {
    const urls = [
      "https://naacp.org/find-resources/grants/powershift-entrepreneur-grant",
      "https://naacp.org/find-resources/grants/naacp-and-leslies-inc-certification-boost-grant",
      "https://naacp.org/find-resources/grants/keep-it-local-business-fund",
      "https://naacp.org/find-resources/grants/inclusive-beauty-fund-grant",
      "https://naacp.org/grants/backing-the-bar",
    ];

    for (const url of urls) {
      expect(
        allGrants.some((grant) => grant.directApplyUrl === url),
        url,
      ).toBe(true);
    }
  });

  it("includes the NAACP program suite with amounts, status, and requirements", () => {
    const ids = [
      "naacp-powershift-entrepreneur-grant",
      "naacp-leslies-certification-boost",
      "naacp-keep-it-local-business-fund",
      "naacp-loreal-inclusive-beauty-fund",
      "naacp-power-forward-small-business-grant",
      "naacp-bacardi-backing-the-bar",
      "naacp-beygood-small-business-impact-fund",
    ];

    for (const id of ids) {
      const grant = corporateRegistry.find((entry) => entry.id === id);
      expect(grant, id).toBeDefined();
      if (!grant) continue;
      expect(grant.directoryOnly, id).toBe(true);
      expect(grant.status, id).toBeTruthy();
      expect(grant.deadline.length, id).toBeGreaterThan(0);
      expect(grant.summaryText.length, id).toBeGreaterThan(0);
      expect(grant.prerequisites?.length, id).toBeGreaterThan(0);
      expect(grant.demographicSetAsides).toContain("african_diaspora");
    }
  });

  it("keeps the geographic limits on the restricted NAACP programs", () => {
    const powerForward = corporateRegistry.find(
      (grant) => grant.id === "naacp-power-forward-small-business-grant",
    );
    const leslies = corporateRegistry.find(
      (grant) => grant.id === "naacp-leslies-certification-boost",
    );

    expect(powerForward?.geographicScope).toEqual({
      level: "state_specific",
      allowedStates: ["CT", "MA", "ME", "NH", "RI", "VT"],
    });
    expect(leslies?.geographicScope).toEqual({
      level: "state_specific",
      allowedStates: ["AZ", "CA", "FL", "GA", "TX"],
    });
  });

  it("keeps the verified pre-launch women and minority programs actionable", () => {
    for (const id of [
      "women-founders-grant",
      "galaxy-grant-women-minority",
      "herrise-microgrant",
    ]) {
      const grant = corporateRegistry.find((entry) => entry.id === id);
      expect(grant, id).toBeDefined();
      if (!grant) continue;
      expect(grant.directoryOnly, id).toBe(false);
      expect(grant.status, id).toBe("open");
      expect(grant.deadline.length, id).toBeGreaterThan(0);
      expect(grant.summaryText.length, id).toBeGreaterThan(0);
    }
  });

  it("keeps closed programs separate from archived ones", () => {
    expect(
      corporateRegistry.find((grant) => grant.id === "naacp-bacardi-backing-the-bar")?.status,
    ).toBe("closed");
    expect(
      corporateRegistry.find((grant) => grant.id === "naacp-beygood-small-business-impact-fund")
        ?.status,
    ).toBe("archived");
    expect(
      corporateRegistry.find((grant) => grant.id === "naacp-powershift-entrepreneur-grant")?.status,
    ).toBe("closed");
  });

  it("hides state-restricted programs from users outside those states", () => {
    const powerForward = corporateRegistry.find(
      (grant) => grant.id === "naacp-power-forward-small-business-grant",
    );
    const national = corporateRegistry.find((grant) => grant.id === "naacp-grants");
    if (!powerForward || !national) throw new Error("NAACP fixtures are missing.");

    expect(grantMatchesState(powerForward, "IA")).toBe(false);
    expect(grantMatchesState(powerForward, "MA")).toBe(true);
    expect(grantMatchesState(national, "IA")).toBe(true);
    expect(grantMatchesState(powerForward, "")).toBe(true);
  });

  it("covers South Carolina with Greenville and ACRE programs", () => {
    const ids = [
      "sc-acre-curriculum",
      "sc-acre-advanced",
      "sc-greenville-opportunity-microenterprise",
      "sc-greenville-local-roots",
    ];

    for (const id of ids) {
      const grant = allGrants.find((entry) => entry.id === id);
      expect(grant, id).toBeDefined();
      if (!grant) continue;
      expect(grant.geographicScope.allowedStates, id).toContain("SC");
      expect(grant.summaryText.length, id).toBeGreaterThan(0);
      expect(grant.prerequisites?.length, id).toBeGreaterThan(0);
    }

    const localRoots = allGrants.find((entry) => entry.id === "sc-greenville-local-roots");
    if (!localRoots) throw new Error("Local Roots fixture is missing.");
    expect(localRoots.minMonthsInBusiness).toBe(12);
    expect(localRoots.directoryOnly).toBe(true);
    expect(localRoots.isRolling).toBe(false);
    expect(localRoots.awardCeiling).toBe(25000);
    expect(localRoots.awardFloor).toBe(10000);
    expect(localRoots.geographicScope.allowedCities).toEqual(["Greenville"]);
    expect(grantMatchesLocation(localRoots, "Greenville, SC")).toBe(true);
    expect(grantMatchesLocation(localRoots, "Columbia, SC")).toBe(false);

    const acreCurriculum = allGrants.find((entry) => entry.id === "sc-acre-curriculum");
    const acreAdvanced = allGrants.find((entry) => entry.id === "sc-acre-advanced");
    if (!acreCurriculum || !acreAdvanced) throw new Error("ACRE fixtures are missing.");
    expect(acreCurriculum.directoryOnly).toBe(true);
    expect(acreCurriculum.isRolling).toBe(false);
    expect(acreAdvanced.directoryOnly).toBe(true);
    expect(acreAdvanced.minMonthsInBusiness).toBe(12);

    const opportunity = allGrants.find(
      (entry) => entry.id === "sc-greenville-opportunity-microenterprise",
    );
    if (!opportunity) throw new Error("OpportUnity fixture is missing.");
    expect(opportunity.awardCeiling).toBe(10000);
    expect(opportunity.status).toBe("open");
    expect(opportunity.eligibleEntityTypes).toContain("individual");
    expect(grantMatchesLocation(opportunity, "Greenville, SC")).toBe(true);
  });

  it("adds Iowa start-up programs that a founder in the case study can use", () => {
    const ddp = localRegistry.find((grant) => grant.id === "ia-ddp-entrepreneur-grant");
    if (!ddp) throw new Error("Downtown Davenport Entrepreneur Grant is missing.");
    expect(grantMatchesLocation(ddp, "Davenport, IA")).toBe(true);
    expect(ddp.eligibleEntityTypes).toContain("for_profit");
    expect(ddp.costSharingRequired).toBe(false);
    expect(ddp.directApplyUrl).toMatch(/^https:\/\/www\.downtowndavenport\.com\//);

    const invest = localRegistry.find((grant) => grant.id === "ia-invest-dsm-commercial-grant");
    if (!invest) throw new Error("Invest DSM Commercial Grant is missing.");
    expect(grantMatchesLocation(invest, "Des Moines, IA")).toBe(true);
    expect(grantMatchesLocation(invest, "Davenport, IA")).toBe(false);
    // A match requirement is disclosed, not hidden, and it is still a grant.
    expect(invest.costSharingRequired).toBe(true);

    const choose = stateRegistry.find((grant) => grant.id === "ia-choose-iowa-value-added");
    if (!choose) throw new Error("Choose Iowa Value-Added Grant is missing.");
    expect(grantMatchesLocation(choose, "Davenport, IA")).toBe(true);
    expect(choose.deadline).toMatch(/December 1, 2026/);
    expect(choose.summaryText).toMatch(/one-to-one match/);

    const manufacturing = stateRegistry.find((grant) => grant.id === "ia-manufacturing-4-0");
    if (!manufacturing) throw new Error("Manufacturing 4.0 is missing.");
    expect(manufacturing.prerequisites?.length).toBe(3);
    expect(manufacturing.deadline).toMatch(/January 29, 2027/);
  });

  it("lists Iowa's SBIR/STTR match and the corrected POCR terms", () => {
    const seedFund = stateRegistry.find((grant) => grant.id === "ia-americas-seed-fund");
    const pocr = stateRegistry.find((grant) => grant.id === "ia-ieda-pocr");

    expect(seedFund?.awardCeiling).toBe(75000);
    expect(seedFund?.geographicScope.allowedStates).toEqual(["IA"]);
    expect(seedFund?.summaryText).toMatch(/Phase I/);

    expect(pocr?.awardCeiling).toBe(50000);
    expect(pocr?.costSharingRequired).toBe(true);
    expect(pocr?.prerequisites?.join(" ")).toMatch(/two actively engaged co-founders/);
  });
});

describe("A bartender who is a single mother", () => {
  // The complaint that started this: a 40-year-old single mother tending bar
  // should not see an empty match list. She is a sole proprietor in Des Moines,
  // pre-launch, needs working capital, and is a woman — nothing exotic.
  const profile = {
    projectName: "Corner Bar",
    entityType: "Sole Proprietor / Creator",
    sectorCode: "RT",
    industry: "Bar and beverage service",
    lifecycleStage: "Pre-launch",
    fundingPurpose: "Working capital",
    fundingGoal: "15000",
    location: "Des Moines, IA",
    demographics: ["Woman-Owned"],
  };

  it("finds at least three actionable non-dilutive matches in the curated catalogue", () => {
    const matches = corporateRegistry.filter((grant) => {
      const score = scoreGrantOpportunity({
        opportunity: scoringInputFromUnifiedGrant(grant),
        profile,
        evidence: [],
      });
      return isActionableGrant(grant, score.eligible);
    });

    expect(matches.map((grant) => grant.id)).toEqual(
      expect.arrayContaining(["awesome-foundation-microgrant", "galaxy-grant-women-minority"]),
    );
    expect(matches.length).toBeGreaterThanOrEqual(3);
  });

  it("does not score a grant until the intake is complete", () => {
    const score = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(
        corporateRegistry.find((grant) => grant.id === "awesome-foundation-microgrant")!,
      ),
      profile: { ...profile, industry: "" },
      evidence: [],
    });

    // An incomplete intake must not produce matches, and onboarding will not
    // save one; otherwise a founder lands on an empty list with no explanation.
    expect(score.eligible).toBe(false);
    expect(score.hardDisqualifiers.join(" ")).toMatch(/Complete the intake field: Industry/);
  });
});

describe("A hairstylist in Iowa opening her own studio", () => {
  // The case that prompted this: a woman in Iowa already does hair and needs
  // grant money for a studio lease and equipment. Her trade is not a research
  // or manufacturing niche, so the catalogue has to reach her through
  // women-owned and hair-care-specific programs instead.
  // She already earns money doing hair; what is new is the studio lease and the
  // equipment, so the intake records an operating business, not a bare idea.
  const profile = {
    projectName: "Hair studio",
    entityType: "Sole Proprietor / Creator",
    sectorCode: "PS",
    industry: "Hair salon and cosmetology services",
    lifecycleStage: "Established Business (1+ Years)",
    fundingPurpose: "Rent, lease & buildout",
    fundingGoal: "20000",
    location: "Cedar Rapids, IA",
    demographics: ["Woman-Owned", "Black/African Diaspora"],
    monthsInBusiness: 24,
    annualRevenue: 40_000,
  };

  const scoreFor = (grant: (typeof allGrants)[number]) =>
    scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(grant),
      profile,
      evidence: [],
    });

  it("names the hair-care category grant inside the Amber Grant entry", () => {
    const amber = corporateRegistry.find((grant) => grant.id === "amber-grant-for-women");
    if (!amber) throw new Error("Missing Amber Grant");
    expect(amber.summaryText).toMatch(/Hair Care & Skincare/);
    expect(amber.summaryText).toMatch(/cosmetology/i);
  });

  it("lists the salon-suite grant that pays a deposit and first month", () => {
    const suite = corporateRegistry.find(
      (grant) => grant.id === "salon-suite-pathway-independence-grant",
    );
    if (!suite) throw new Error("Missing salon-suite grant");
    expect(suite.awardCeiling).toBe(1000);
    expect(suite.countryScope).toBe("US");
    expect(suite.summaryText).toMatch(/security deposit/i);
    expect(grantMatchesLocation(suite, "Cedar Rapids, IA")).toBe(true);
  });

  it("offers her only programs she can enter without paying a fee", () => {
    // The feed she actually sees: open, non-dilutive, geography-checked, and
    // free to enter across every pool, not just the corporate registry.
    const visible = allGrants
      .filter((grant) => grantMatchesLocation(grant, profile.location))
      .filter((grant) => isNonDilutiveGrant(grant))
      .filter((grant) => isActionableGrant(grant, scoreFor(grant).eligible));
    const actionable = visible.map((grant) => grant.id);

    for (const grant of visible) {
      expect(isFreeToEnter(grant), `${grant.id} charges an entry fee`).toBe(true);
    }

    expect(actionable).toEqual(
      expect.arrayContaining([
        "amber-grant-for-women",
        "galaxy-grant-women-minority",
        "skys-the-limit-friends-family-fund",
        "business-freedom-grant",
      ]),
    );
    expect(actionable.length).toBeGreaterThan(0);

    // Every pay-to-enter program without a published waiver is gone, even
    // though it is open: paying $15–$25 to be considered is not the deal.
    for (const grant of corporateRegistry) {
      if (isFreeToEnter(grant)) continue;
      expect(actionable, grant.id).not.toContain(grant.id);
    }

    const chooseIowa = stateRegistry.find((grant) => grant.id === "ia-choose-iowa-value-added");
    if (!chooseIowa) throw new Error("Missing Choose Iowa Value-Added");
    expect(scoreFor(chooseIowa).eligible).toBe(false);
  });
});

describe("Someone opening a daycare in Cedar Rapids", () => {
  // There is no open grant that pays a person to open a daycare; what exists in
  // Iowa is a preschool-partnership grant and employer-side money. Both are
  // kept as free, Iowa-only directory records so a child care search finds them
  // and reads their real conditions instead of turning up nothing.
  const profile = {
    projectName: "Daycare center",
    entityType: "LLC / Corporation",
    sectorCode: "HL",
    industry: "Child day care services",
    lifecycleStage: "Pre-launch",
    fundingPurpose: "Rent, lease & buildout",
    fundingGoal: "150000",
    location: "Cedar Rapids, IA",
    demographics: ["Woman-Owned", "Black/African Diaspora"],
  };

  const childCareIds = ["ia-early-childhood-continuum-of-care", "ia-child-care-business-incentive"];

  const grantFor = (id: string) => {
    const grant = stateRegistry.find((entry) => entry.id === id);
    if (!grant) throw new Error(`Missing ${id}`);
    return grant;
  };

  it("lists Iowa's child care programs as free, Iowa-only watch records", () => {
    for (const id of childCareIds) {
      const grant = grantFor(id);
      expect(grant.isFreeToApply, id).toBe(true);
      expect(grant.geographicScope.allowedStates, id).toEqual(["IA"]);
      expect(grant.industryTags, id).toContain("child day care");
      // Neither is open today, so neither may be shown as an actionable match.
      expect(grant.directoryOnly, id).toBe(true);
      expect(grant.deadline.length, id).toBeGreaterThan(0);
      expect(grant.summaryText.length, id).toBeGreaterThan(120);
    }
  });

  it("scores them for child care and keeps them away from a hair salon", () => {
    for (const id of childCareIds) {
      const daycare = scoreGrantOpportunity({
        opportunity: scoringInputFromUnifiedGrant(grantFor(id)),
        profile,
        evidence: [],
      });
      expect(daycare.hardDisqualifiers.join(" "), id).not.toMatch(/target industries/);

      const salon = scoreGrantOpportunity({
        opportunity: scoringInputFromUnifiedGrant(grantFor(id)),
        profile: {
          ...profile,
          projectName: "Hair studio",
          sectorCode: "PS",
          industry: "Hair salon and cosmetology services",
        },
        evidence: [],
      });
      expect(salon.eligible, id).toBe(false);
      expect(salon.hardDisqualifiers.join(" "), id).toMatch(/target industries/);
    }
  });
});
