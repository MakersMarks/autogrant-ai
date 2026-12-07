import { describe, expect, it } from "vitest";

import { buildNonDilutivePlan } from "@/lib/non-dilutive-funding";
import { getIndustryDocumentRequirements } from "@/lib/compliance/industry-documents";
import { isNonDilutiveGrant } from "@/lib/grants/feed-policy";
import { grantMatchesLocation } from "@/lib/grants/geography";
import { selectRegistryPools } from "@/lib/grants-gov/grants.functions";
import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";
import { stateRegistry } from "@/lib/grants/sources/state-registry";
import { isUnitedStatesLocation, parseLocation } from "@/lib/grants-gov/rules";
import {
  scoreGrantOpportunity,
  scoringInputFromUnifiedGrant,
  type GrantScoringProfile,
} from "@/lib/grants-gov/scoring";

const CEDAR_RAPIDS_MINING: GrantScoringProfile = {
  projectName: "Nimba Gold Recovery",
  entityType: "LLC / Corp registered",
  sectorCode: "BC",
  industry: "Gold mining — Nimba County, Liberia",
  lifecycleStage: "Established Business (1+ Years)",
  fundingPurpose: "Equipment & Machinery",
  fundingGoal: "$2,500,000",
  location: "Cedar Rapids, IA",
  demographics: ["Woman-Owned", "Black/African Diaspora"],
  monthsInBusiness: 36,
  employeeCount: 12,
  annualRevenue: 250_000,
};

function scoreRegistryGrant(id: string, profile: GrantScoringProfile) {
  const grant = stateRegistry.find((entry) => entry.id === id);
  if (!grant) throw new Error(`Missing registry grant ${id}`);
  return scoreGrantOpportunity({
    opportunity: scoringInputFromUnifiedGrant(grant),
    profile,
    evidence: [],
  });
}

describe("country-aware location parsing", () => {
  it("reads Cedar Rapids as a U.S. city and state", () => {
    expect(parseLocation("Cedar Rapids, IA")).toMatchObject({
      city: "Cedar Rapids",
      stateCode: "IA",
      stateName: "Iowa",
      country: "United States",
      countryCode: "US",
      inUnitedStates: true,
      display: "Cedar Rapids, Iowa",
    });
    expect(isUnitedStatesLocation("Cedar Rapids, IA")).toBe(true);
  });

  it("reads Monrovia, Liberia as a city and country, not a street and city", () => {
    expect(parseLocation("Monrovia, Liberia")).toMatchObject({
      city: "Monrovia",
      street: "",
      stateCode: "",
      country: "Liberia",
      countryCode: "LR",
      inUnitedStates: false,
      display: "Monrovia, Liberia",
    });
    expect(parseLocation("123 Main St, Monrovia, Liberia")).toMatchObject({
      street: "123 Main St",
      city: "Monrovia",
      countryCode: "LR",
    });
    expect(isUnitedStatesLocation("Monrovia, Liberia")).toBe(false);
  });

  it("classifies six representative applicant locations", () => {
    const cases = [
      ["Cedar Rapids, IA", true, "US"],
      ["Greenville, SC", true, "US"],
      ["Nashville, TN", true, "US"],
      ["Monrovia, Liberia", false, "LR"],
      ["Toronto, Canada", false, "CA"],
      ["London, United Kingdom", false, "GB"],
    ] as const;
    for (const [location, inUnitedStates, countryCode] of cases) {
      expect(parseLocation(location), location).toMatchObject({ inUnitedStates, countryCode });
    }
  });

  it("keeps an explicit USA suffix from becoming part of the city", () => {
    expect(parseLocation("Cedar Rapids, Iowa, USA")).toMatchObject({
      city: "Cedar Rapids",
      stateCode: "IA",
      countryCode: "US",
      inUnitedStates: true,
    });
  });
});

describe("U.S.-only and state-only programs fail closed", () => {
  it("does not mark a U.S.-only national prize eligible for a Liberian address", () => {
    const amber = corporateRegistry.find((grant) => grant.id === "amber-grant-for-women");
    expect(amber?.countryScope).toBe("US_CA");
    if (!amber) return;
    const score = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(amber),
      profile: { ...CEDAR_RAPIDS_MINING, location: "Monrovia, Liberia" },
      evidence: [],
    });
    expect(score.eligible).toBe(false);
    expect(score.hardDisqualifiers.join(" ")).toMatch(
      /United States or Canada.*outside those countries/i,
    );
  });

  it("hides state-scoped programs from a known foreign location", () => {
    for (const grant of stateRegistry) {
      expect(grantMatchesLocation(grant, "Monrovia, Liberia"), grant.id).toBe(false);
    }
  });

  it("shows only Iowa state programs to a Cedar Rapids applicant", () => {
    const visible = stateRegistry
      .filter((grant) => grantMatchesLocation(grant, "Cedar Rapids, IA"))
      .map((grant) => grant.id)
      .sort();
    expect(visible).toEqual([
      "ia-americas-seed-fund",
      "ia-child-care-business-incentive",
      "ia-choose-iowa-value-added",
      "ia-early-childhood-continuum-of-care",
      "ia-ieda-demonstration-fund",
      "ia-ieda-pocr",
      "ia-main-street-open-4-business",
      "ia-manufacturing-4-0",
    ]);
  });
});

describe("mining Vault checklist", () => {
  it("requires the U.S. entity and host-country mining evidence", () => {
    const keys = getIndustryDocumentRequirements(
      "Gold mining — Nimba County, Liberia",
      "LLC / Corp registered",
    ).map((item) => item.key);

    expect(keys).toEqual(
      expect.arrayContaining([
        "entity_proof",
        "ein",
        "sam_registration_record",
        "mineral_license",
        "environmental_clearance",
        "social_license",
        "mine_safety_plan",
        "technical_report",
        "offtake_agreement",
        "export_license",
      ]),
    );
  });
});

describe("Cedar Rapids mining profile", () => {
  it("does not present the Iowa tech programs as eligible for a mine", () => {
    const pocr = scoreRegistryGrant("ia-ieda-pocr", CEDAR_RAPIDS_MINING);
    expect(pocr.eligible).toBe(false);
    expect(pocr.hardDisqualifiers.join(" ")).toMatch(/targets advanced manufacturing/i);

    const demonstration = scoreRegistryGrant("ia-ieda-demonstration-fund", CEDAR_RAPIDS_MINING);
    expect(demonstration.eligible).toBe(false);
    expect(demonstration.hardDisqualifiers.join(" ")).toMatch(/targets advanced manufacturing/i);
  });

  it("does not present an SBIR matching program without a federal award", () => {
    const seed = scoreRegistryGrant("ia-americas-seed-fund", CEDAR_RAPIDS_MINING);
    expect(seed.eligible).toBe(false);
    expect(seed.hardDisqualifiers.join(" ")).toMatch(/SBIR\/STTR Phase I/i);
  });

  it("keeps a program with an unverifiable district rule eligible but warns", () => {
    const mainStreet = scoreRegistryGrant("ia-main-street-open-4-business", CEDAR_RAPIDS_MINING);
    expect(mainStreet.eligible).toBe(true);
    expect(mainStreet.fitWarnings.join(" ")).toMatch(/designated district/i);
  });

  it("keeps national women- and minority-owned programs eligible in Iowa", () => {
    const amber = corporateRegistry.find((grant) => grant.id === "amber-grant-for-women");
    const galaxy = corporateRegistry.find((grant) => grant.id === "galaxy-grant-women-minority");
    expect(amber).toBeDefined();
    expect(galaxy).toBeDefined();
    for (const grant of [amber, galaxy]) {
      if (!grant) continue;
      const score = scoreGrantOpportunity({
        opportunity: scoringInputFromUnifiedGrant(grant),
        profile: CEDAR_RAPIDS_MINING,
        evidence: [],
      });
      expect(score.eligible, grant.id).toBe(true);
      expect(score.fitScore, grant.id).toBeGreaterThan(0);
      expect(score.fitWarnings.join(" "), grant.id).not.toMatch(/add a state or country/i);
    }
  });

  it("honors the U.S./Canada scope without treating Canada as foreign to it", () => {
    const amber = corporateRegistry.find((grant) => grant.id === "amber-grant-for-women");
    if (!amber) throw new Error("Missing Amber Grant");
    const toronto = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(amber),
      profile: { ...CEDAR_RAPIDS_MINING, location: "Toronto, Canada" },
      evidence: [],
    });
    expect(toronto.eligible).toBe(true);
  });

  it("marks loan programs as repayable and excludes them from the grant feed", () => {
    const pocr = stateRegistry.find((entry) => entry.id === "ia-ieda-pocr");
    const demonstration = stateRegistry.find((entry) => entry.id === "ia-ieda-demonstration-fund");
    expect(pocr?.requiresRepayment).toBe(true);
    expect(demonstration?.requiresRepayment).toBe(true);
    if (pocr) expect(isNonDilutiveGrant(pocr)).toBe(false);
    if (demonstration) expect(isNonDilutiveGrant(demonstration)).toBe(false);
    const amber = corporateRegistry.find((grant) => grant.id === "amber-grant-for-women");
    if (amber) expect(isNonDilutiveGrant(amber)).toBe(true);

    const pools = selectRegistryPools({
      state: "IA",
      location: "Cedar Rapids, IA",
      lifecycleStage: CEDAR_RAPIDS_MINING.lifecycleStage,
    });
    const directoryIds = [...(pools["State"] ?? []), ...(pools["Local"] ?? [])].map(
      (grant) => grant.id,
    );
    expect(directoryIds).not.toContain("ia-ieda-pocr");
    expect(directoryIds).not.toContain("ia-ieda-demonstration-fund");
    expect(directoryIds.length).toBeGreaterThan(0);
  });

  it("builds a non-dilutive-only plan for the mining company", () => {
    const plan = buildNonDilutivePlan({
      industry: CEDAR_RAPIDS_MINING.industry,
      fundingGoal: CEDAR_RAPIDS_MINING.fundingGoal,
      location: CEDAR_RAPIDS_MINING.location,
      entityType: CEDAR_RAPIDS_MINING.entityType,
      lifecycleStage: CEDAR_RAPIDS_MINING.lifecycleStage,
      fundingPurpose: CEDAR_RAPIDS_MINING.fundingPurpose,
      projectName: CEDAR_RAPIDS_MINING.projectName,
    });

    expect(plan.archetype).toBe("capital_intensive");
    expect(plan.overseasProject).toBe("Liberia");
    expect(plan.headline).toMatch(/non-dilutive only/i);
    expect(
      plan.instruments.every((item) => item.repayable === false && item.dilutive === false),
    ).toBe(true);
    const ids = plan.instruments.map((instrument) => instrument.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "ustda",
        "matched-grants",
        "sbir",
        "federal-minerals-grants",
        "sbdc",
      ]),
    );
    expect(ids).not.toContain("sba-7a");
    expect(ids).not.toContain("dfc");
    expect(ids).not.toContain("ecicog-rlf");
    expect(ids).not.toContain("iowa-ssbci");
    const excluded = plan.excluded.map((item) => item.name).join(" ");
    expect(excluded).toMatch(/SBA 7\(a\)/);
    expect(excluded).toMatch(/DFC project debt/);
    expect(excluded).toMatch(/Strategic equity/);
    expect(excluded).toMatch(/Offtake prepayment/);
    expect(excluded).toMatch(/TSB financing/);
    expect(plan.uses.find((use) => use.purpose === "Mine construction")?.fit).toMatch(
      /Not available/i,
    );
    expect(plan.localHelp?.name).toMatch(/Kirkwood/);
    expect(plan.nextSteps.join(" ")).toMatch(/USTDA/);
    expect(plan.cautions.join(" ")).toMatch(/Cost share is your cash/);
    expect(plan.instruments.find((item) => item.id === "matched-grants")?.caution).toMatch(
      /not government grants/i,
    );
  });
});
