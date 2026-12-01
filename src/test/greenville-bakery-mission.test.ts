import { describe, expect, it } from "vitest";

import { scoreGrantOpportunity, scoringInputFromUnifiedGrant } from "@/lib/grants-gov/scoring";
import { searchSiteGrantListings } from "@/lib/grants-gov/grants.functions";
import { defaultSearchAwardCeiling } from "@/lib/grants/feed-policy";
import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";
import { localRegistry } from "@/lib/grants/sources/local-registry";
import { stateRegistry } from "@/lib/grants/sources/state-registry";

/**
 * The product's mission profile: a Black woman founder opening a bakery in
 * Greenville, SC who needs roughly $50,000. These assertions guard the two
 * things that make the app useful to her — the Greenville/South Carolina
 * programs must actually surface, and the app must not present a program she
 * cannot apply to as if she could.
 */
const location = "12 Main St, Greenville, SC 29601";

const profile = {
  projectName: "Sweet Carolina Bakery",
  entityType: "LLC",
  sectorCode: "BC",
  industry: "Bakery",
  lifecycleStage: "Idea / Pre-Launch Founder",
  fundingPurpose: "Open a neighborhood bakery",
  fundingGoal: "50000",
  location,
  demographics: ["black_owned", "women_owned"],
};

const registry = [...stateRegistry, ...localRegistry, ...corporateRegistry];

function registryGrant(id: string) {
  const grant = registry.find((item) => item.id === id);
  if (!grant) throw new Error(`Missing registry grant ${id}`);
  return grant;
}

function feed(lifecycleStage = profile.lifecycleStage) {
  return searchSiteGrantListings({
    query: "",
    state: "SC",
    location,
    lifecycleStage,
    entityType: "LLC",
    includeFederal: false,
  });
}

describe("mission: Greenville bakery founder seeking $50k", () => {
  it("surfaces the Greenville and South Carolina programs she can actually use", async () => {
    const ids = (await feed()).map((grant) => String(grant.id));

    expect(ids).toEqual(expect.arrayContaining(["sc-greenville-opportunity-microenterprise"]));
    expect(ids).toEqual(expect.arrayContaining(["sc-acre-curriculum"]));
    expect(ids.some((id) => id.includes("amber-grant"))).toBe(true);
    expect(ids.some((id) => id.includes("verizon"))).toBe(true);
  });

  it("never lets zero-value directory stubs fill the result window", async () => {
    const results = await feed();
    const firstDirectory = results.findIndex((grant) => grant.directoryOnly);
    const lastActionable = results.reduce(
      (last, grant, index) => (grant.directoryOnly ? last : index),
      -1,
    );

    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.directoryOnly).toBe(false);
    expect(results.filter((grant) => grant.directoryOnly).length).toBeLessThanOrEqual(3);
    expect(firstDirectory === -1 || firstDirectory > lastActionable).toBe(true);
    expect(results.map((grant) => String(grant.id))).not.toEqual(
      expect.arrayContaining(["ushcc", "lban", "nglcc", "startout", "first-nations"]),
    );
  });

  it("keeps every program inside her geography", async () => {
    const results = await feed();

    for (const grant of results) {
      expect(String(grant.id)).not.toMatch(/^(tn|ia|ky|ga|nc)-/);
    }
  });

  it("tells her the truth about a program whose cycle is closed", async () => {
    const grant = registryGrant("sc-greenville-local-roots");
    expect(grant.directoryOnly).toBe(true);
    expect(grant.minMonthsInBusiness).toBe(12);

    const score = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(grant),
      profile: { ...profile, lifecycleStage: "Operating (1+ year)", monthsInBusiness: 14 },
      evidence: [],
    });

    expect(score.eligible).toBe(false);
    expect(score.hardDisqualifiers.join(" ")).toMatch(/closed|directory/i);
  });

  it("never hides a program at or below what she is trying to raise", () => {
    expect(defaultSearchAwardCeiling("$50,000")).toBe(50000);
    expect(defaultSearchAwardCeiling("50k")).toBe(50000);
    expect(defaultSearchAwardCeiling("$10,000")).toBe(25000);
    expect(defaultSearchAwardCeiling(null)).toBe(25000);
    expect(defaultSearchAwardCeiling("")).toBe(25000);
  });

  it("counts her toward the programs reserved for founders like her", async () => {
    const opportunity = scoreGrantOpportunity({
      opportunity: scoringInputFromUnifiedGrant(
        registryGrant("sc-greenville-opportunity-microenterprise"),
      ),
      profile,
      evidence: [],
    });

    expect(opportunity.eligible).toBe(true);
    expect(opportunity.vaultReadiness.missing.length).toBeGreaterThan(0);
  });
});
