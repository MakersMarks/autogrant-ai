import { describe, expect, it } from "vitest";

import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";
import { localRegistry } from "@/lib/grants/sources/local-registry";
import { stateRegistry } from "@/lib/grants/sources/state-registry";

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
