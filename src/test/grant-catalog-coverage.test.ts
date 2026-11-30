import { describe, expect, it } from "vitest";

import { grantAmountLabel } from "@/lib/grants/catalog-display";
import { grantMatchesState } from "@/lib/grants/geography";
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
