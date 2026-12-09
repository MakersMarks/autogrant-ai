import { describe, expect, it } from "vitest";

import { corporateRegistry } from "@/lib/grants/sources/corporate-registry";
import { demographicRequirementMatches } from "@/lib/grants-gov/rules";
import { deriveQuizOutcome } from "@/lib/quiz/derive";

describe("justice-track listings", () => {
  it("does not carry equity, lead-generation or training-only listings", () => {
    const ids = corporateRegistry.map((entry) => entry.id);
    for (const removed of [
      "redemption-ventures",
      "defy-ventures-programs",
      "inmates-to-entrepreneurs-programs",
    ]) {
      expect(ids, removed).not.toContain(removed);
    }
  });

  it("still restricts a justice listing to justice-impacted applicants when one is present", () => {
    const justice = corporateRegistry.filter((entry) =>
      entry.demographicSetAsides.includes("justice_impacted"),
    );
    for (const grant of justice) {
      expect(grant.requiresStrictDemographic, grant.id).toBe(true);
      expect(grant.requiresRepayment, grant.id).toBeUndefined();
      expect(grant.isDilutive, grant.id).toBeUndefined();
    }
    expect(demographicRequirementMatches(["justice_impacted"], ["justice_impacted"])).toBe(true);
    expect(demographicRequirementMatches(["justice_impacted"], ["black_owned"])).toBe(false);
  });

  it("limits the District of Columbia program to DC", () => {
    const dc = corporateRegistry.find((entry) => entry.id === "dc-aspire-entrepreneurship");
    if (!dc) return;
    expect(dc.geographicScope).toEqual({ level: "state_specific", allowedStates: ["DC"] });
    expect(dc.grantTier).toBe("Foundation");
  });

  it("matches the tag the quiz produces for a returning citizen", () => {
    const outcome = deriveQuizOutcome({ j_justice_impacted: "returning_citizen" });
    expect(outcome.demographics).toContain("justice_impacted");
    expect(demographicRequirementMatches(["justice_impacted"], outcome.demographics)).toBe(true);
  });
});
