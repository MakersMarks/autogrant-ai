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

  it("drops closed and non-grant listings instead of padding the catalog", () => {
    const ids = allGrants.map((grant) => grant.id);
    for (const removed of [
      "naacp-powershift-entrepreneur-grant",
      "naacp-bacardi-backing-the-bar",
      "naacp-beygood-small-business-impact-fund",
      "hello-alice-growth-fund",
      "black-ambition-prize",
      "fedex-small-business",
      "ia-ieda-pocr",
      "cleveland-steelyard-small-business-grant",
    ]) {
      expect(ids, removed).not.toContain(removed);
    }
    // A program whose cycle ended stays in the file as closed, never as an
    // actionable listing, and it keeps the close date that ended it.
    for (const grant of allGrants.filter((entry) => entry.status === "closed")) {
      expect(isActionableGrant(grant, true), grant.id).toBe(false);
      expect(grant.closeDate, grant.id).toMatch(/^\d{4}-\d{2}-\d{2}/u);
    }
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

  it("hides state-restricted programs from users outside those states", () => {
    const sc = stateRegistry.find((grant) => grant.id === "sc-scra-startup-grant");
    if (!sc) throw new Error("SC fixtures are missing.");

    expect(grantMatchesState(sc, "IA")).toBe(false);
    expect(grantMatchesState(sc, "SC")).toBe(true);
  });

  it("covers South Carolina with checked state rows and Greenville programs", () => {
    for (const id of ["sc-step", "sc-relentless-challenge", "sc-scra-startup-grant"]) {
      const grant = stateRegistry.find((entry) => entry.id === id);
      expect(grant, id).toBeDefined();
      expect(grant!.geographicScope.allowedStates, id).toEqual(["SC"]);
      expect(grant!.summaryText.length, id).toBeGreaterThan(0);
    }

    const localRoots = allGrants.find((entry) => entry.id === "sc-greenville-local-roots");
    if (!localRoots) throw new Error("Local Roots fixture is missing.");
    expect(localRoots.directoryOnly).toBe(true);
    expect(localRoots.awardCeiling).toBe(25000);
    expect(grantMatchesLocation(localRoots, "Greenville, SC")).toBe(true);
    expect(grantMatchesLocation(localRoots, "Columbia, SC")).toBe(false);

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

  it("lists Iowa SBIR/STTR match and never a repayable program", () => {
    const seedFund = stateRegistry.find((grant) => grant.id === "ia-americas-seed-fund");

    expect(seedFund?.awardCeiling).toBe(75000);
    expect(seedFund?.geographicScope.allowedStates).toEqual(["IA"]);
    expect(seedFund?.summaryText).toMatch(/Phase I/);
    expect(stateRegistry.find((grant) => grant.id === "ia-ieda-pocr")).toBeUndefined();
    expect(
      stateRegistry.find((grant) => grant.id === "ia-ieda-demonstration-fund"),
    ).toBeUndefined();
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

    const matchedIds = matches.map((grant) => grant.id);
    expect(matchedIds).toContain("galaxy-grant-women-minority");
    // The Awesome Foundation application page does not accept businesses or
    // for-profit entities, so it must not be offered as a business match.
    expect(matchedIds).not.toContain("awesome-foundation-microgrant");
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
        "galaxy-grant-women-minority",
        "skys-the-limit-friends-family-fund",
        "business-freedom-grant",
      ]),
    );
    // Amber charges $15 and its waiver is no longer accepted.
    expect(actionable).not.toContain("amber-grant-for-women");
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
