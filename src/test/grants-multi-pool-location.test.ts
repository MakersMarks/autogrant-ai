import { describe, expect, it } from "vitest";

import { searchSiteGrantListings, selectRegistryPools } from "@/lib/grants-gov/grants.functions";

const SOUTH_CAROLINA_IDS = [
  "sc-acre-curriculum",
  "sc-acre-advanced",
  "sc-greenville-local-roots",
  "sc-greenville-opportunity-microenterprise",
];

function registryIds(state: string, location: string) {
  const pools = selectRegistryPools({
    state,
    location,
    lifecycleStage: "Idea / Pre-Launch Founder",
  });
  return [...(pools["State"] ?? []), ...(pools["Local"] ?? [])];
}

describe("multi-pool directory location filtering", () => {
  it("shows the South Carolina programs to a Greenville profile", () => {
    const grants = registryIds("SC", "Greenville, SC");
    const ids = grants.map((grant) => grant.id);

    for (const id of SOUTH_CAROLINA_IDS) expect(ids, id).toContain(id);

    const localRoots = grants.find((grant) => grant.id === "sc-greenville-local-roots");
    const opportunity = grants.find(
      (grant) => grant.id === "sc-greenville-opportunity-microenterprise",
    );
    expect(localRoots?.directoryOnly).toBe(true);
    expect(opportunity?.directoryOnly).toBe(false);
  });

  it("does not leak South Carolina directory programs to another state", () => {
    const ids = registryIds("TN", "Nashville, TN").map((grant) => grant.id);
    for (const id of SOUTH_CAROLINA_IDS) expect(ids, id).not.toContain(id);
  });

  it("keeps statewide programs in Columbia but not Greenville-only programs", () => {
    const ids = registryIds("SC", "Columbia, SC").map((grant) => grant.id);

    expect(ids).toContain("sc-acre-curriculum");
    expect(ids).toContain("sc-acre-advanced");
    expect(ids).not.toContain("sc-greenville-local-roots");
    expect(ids).not.toContain("sc-greenville-opportunity-microenterprise");
  });
});

describe("Stark directory search", () => {
  it("finds closed directory programs for the matching location", async () => {
    const results = await searchSiteGrantListings({
      query: "ACRE",
      state: "SC",
      location: "Greenville, SC",
      lifecycleStage: "Idea / Pre-Launch Founder",
      includeFederal: false,
    });

    expect(results.some((grant) => grant.id === "sc-acre-curriculum")).toBe(true);
  });

  it("does not return South Carolina programs for a Nashville search", async () => {
    const results = await searchSiteGrantListings({
      query: "ACRE",
      state: "TN",
      location: "Nashville, TN",
      lifecycleStage: "Idea / Pre-Launch Founder",
      includeFederal: false,
    });

    expect(results.some((grant) => grant.id === "sc-acre-curriculum")).toBe(false);
  });
});
