import { describe, expect, it } from "vitest";

import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";
import { demographicRequirementMatches } from "@/lib/grants-gov/rules";
import { deriveQuizOutcome } from "@/lib/quiz/derive";

const JUSTICE_IDS = [
  "redemption-ventures",
  "defy-ventures-programs",
  "inmates-to-entrepreneurs-programs",
  "dc-aspire-entrepreneurship",
];

describe("reentry programs for the justice track", () => {
  it("lists the verified programs the justice answers can reach", () => {
    for (const id of JUSTICE_IDS) {
      const grant = corporateRegistry.find((entry) => entry.id === id);
      expect(grant, id).toBeDefined();
      expect(grant!.directApplyUrl).toMatch(/^https:\/\//u);
      expect(grant!.summaryText.trim().length).toBeGreaterThan(40);
      expect(grant!.prerequisites?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it("never lists one as a loan, equity deal, or open application it cannot verify", () => {
    for (const id of JUSTICE_IDS) {
      const grant = corporateRegistry.find((entry) => entry.id === id)!;
      expect(grant.requiresRepayment).toBeUndefined();
      expect(grant.isDilutive).toBeUndefined();
      expect(grant.directoryOnly).toBe(true);
      expect(grant.status).toBe("unknown");
    }
  });

  it("restricts them to justice-impacted applicants", () => {
    for (const id of JUSTICE_IDS) {
      const grant = corporateRegistry.find((entry) => entry.id === id)!;
      expect(grant.demographicSetAsides).toContain("justice_impacted");
      expect(grant.requiresStrictDemographic).toBe(true);
      expect(demographicRequirementMatches(["justice_impacted"], ["justice_impacted"])).toBe(true);
      expect(demographicRequirementMatches(["justice_impacted"], ["black_owned"])).toBe(false);
    }
  });

  it("limits the District of Columbia program to DC", () => {
    const dc = corporateRegistry.find((entry) => entry.id === "dc-aspire-entrepreneurship")!;
    expect(dc.geographicScope).toEqual({ level: "state_specific", allowedStates: ["DC"] });
    expect(dc.grantTier).toBe("Foundation");
  });

  it("matches the tag the quiz produces for a returning citizen", () => {
    const outcome = deriveQuizOutcome({ j_justice_impacted: "returning_citizen" });
    expect(outcome.demographics).toContain("justice_impacted");
    expect(demographicRequirementMatches(["justice_impacted"], outcome.demographics)).toBe(true);
  });
});
