import { describe, expect, it } from "vitest";

import { searchSiteGrantListings } from "@/lib/grants-gov/grants.functions";

/**
 * The product's mission profile: a Black woman founder opening a bakery in
 * Greenville, SC who needs roughly $50,000. Scoring and directory status for her
 * programs are covered by the registry and feed-policy tests; this file guards the
 * regression she actually hit — her search returning a window of directory stubs
 * with the Greenville and South Carolina programs missing from it.
 */
const feedInput = {
  query: "",
  state: "SC",
  location: "12 Main St, Greenville, SC 29601",
  lifecycleStage: "Idea / Pre-Launch Founder",
  entityType: "LLC",
  includeFederal: false,
};

describe("mission: Greenville bakery founder seeking $50k", () => {
  it("surfaces the Greenville and South Carolina programs she can actually use", async () => {
    const ids = (await searchSiteGrantListings(feedInput)).map((grant) => String(grant.id));

    expect(ids).toEqual(
      expect.arrayContaining(["sc-greenville-opportunity-microenterprise", "sc-acre-curriculum"]),
    );
    expect(ids.some((id) => id.includes("amber-grant"))).toBe(true);
    expect(ids.some((id) => id.includes("verizon"))).toBe(true);
  });

  it("keeps between-cycle directory entries behind the actionable programs", async () => {
    const results = await searchSiteGrantListings(feedInput);
    const directoryFlags = results.map((grant) => grant.directoryOnly === true);

    expect(results.length).toBeGreaterThan(0);
    // false sorts before true: every actionable result, then the directory tail.
    expect(directoryFlags).toEqual([...directoryFlags].sort((a, b) => Number(a) - Number(b)));
    expect(directoryFlags.filter(Boolean).length).toBeLessThanOrEqual(3);
  });
});
