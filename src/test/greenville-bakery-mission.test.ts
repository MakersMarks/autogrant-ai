import { describe, expect, it } from "vitest";

import { searchSiteGrantListings } from "@/lib/grants-gov/grants.functions";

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
  includeFederal: false,
};

describe("mission: Greenville bakery founder seeking $50k", () => {
  it("puts her Greenville and South Carolina programs in the results", async () => {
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
