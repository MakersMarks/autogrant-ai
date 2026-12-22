import { describe, expect, it } from "vitest";

import {
  EMPTY_OWNER_FACTS,
  factsFromProfile,
  factsFromSaved,
  factsWithQuizAnswers,
  factsWithVaultEin,
  hasEinEvidence,
  missingFacts,
  savedFacts,
  screenEligibility,
  stateCodeFromLocation,
  type OwnerFacts,
} from "@/lib/grants/eligibility-screen";

const facts = (over: Partial<OwnerFacts> = {}): OwnerFacts => ({
  entityType: "LLC",
  hasEin: true,
  yearsInBusiness: 4,
  employeeCount: 3,
  state: "IA",
  city: "Des Moines",
  ownerType: "none",
  hasUei: true,
  ...over,
});

describe("eligibility screen", () => {
  it("reads the state code from a saved location", () => {
    expect(stateCodeFromLocation("Des Moines, IA 50309")).toBe("IA");
    expect(stateCodeFromLocation("Austin, TX")).toBe("TX");
    expect(stateCodeFromLocation("Toronto, ON")).toBe("ON");
    expect(stateCodeFromLocation("")).toBe("");
  });

  it("blocks a program limited to another state, with the state named", () => {
    const verdict = screenEligibility(facts(), { title: "Alaska marine", states: ["AK"] });
    expect(verdict.status).toBe("blocked");
    expect(verdict.reason).toContain("Alaska");
    expect(verdict.reason).toContain("Iowa");
  });

  it("blocks a women-only program for a business that is not woman-owned", () => {
    const verdict = screenEligibility(facts({ ownerType: "none" }), {
      title: "Amber Grant for Women",
      setAsides: ["WOSB"],
    });
    expect(verdict.status).toBe("blocked");
    expect(verdict.reason).toContain("woman-owned");
  });

  it("allows a women-only program when the owner says she is woman-owned", () => {
    expect(
      screenEligibility(facts({ ownerType: "woman" }), {
        title: "Amber Grant for Women",
        setAsides: ["WOSB"],
      }).status,
    ).toBe("eligible");
  });

  it("blocks a veteran program for a business with no veteran owner", () => {
    expect(
      screenEligibility(facts({ ownerType: "woman" }), {
        title: "Veteran fund",
        setAsides: ["Veteran"],
      }).status,
    ).toBe("blocked");
  });

  it("asks for the owner type instead of guessing when it is unknown", () => {
    const verdict = screenEligibility(facts({ ownerType: "" }), {
      title: "Women's prize",
      setAsides: ["WOSB"],
    });
    expect(verdict.status).toBe("unknown");
    expect(verdict.missing).toContain("ownerType");
  });

  it("keeps the SAM.gov UEI gate in the backend only", () => {
    expect(
      screenEligibility(facts({ hasUei: null }), { title: "Federal", federal: true }).missing,
    ).not.toContain("hasUei");
    expect(
      screenEligibility(facts({ hasUei: false }), { title: "Federal", federal: true }).status,
    ).toBe("eligible");
    expect(
      screenEligibility(
        facts({ hasUei: null }),
        { title: "Federal", federal: true },
        { includeSam: true },
      ).missing,
    ).toContain("hasUei");
    const blocked = screenEligibility(
      facts({ hasUei: false }),
      { title: "Federal", federal: true, requiresUei: true },
      { includeSam: true },
    );
    expect(blocked.status).toBe("blocked");
    expect(blocked.reason).toContain("SAM.gov");
  });

  it("blocks an over-age business and an over-size employer", () => {
    expect(
      screenEligibility(facts({ yearsInBusiness: 9 }), {
        title: "Young business",
        maxYearsInBusiness: 5,
      }).status,
    ).toBe("blocked");
    expect(
      screenEligibility(facts({ employeeCount: 60 }), { title: "Small team", maxEmployees: 20 })
        .status,
    ).toBe("blocked");
  });

  it("keeps an entity type the program does not accept out", () => {
    expect(
      screenEligibility(facts({ entityType: "Nonprofit" }), {
        title: "Shop only",
        allowedEntityTypes: ["LLC", "Sole Proprietor"],
      }).status,
    ).toBe("blocked");
  });

  it("says eligible only when every published rule passes", () => {
    const verdict = screenEligibility(facts(), {
      title: "Iowa small business grant",
      states: ["IA"],
    });
    expect(verdict.status).toBe("eligible");
    expect(verdict.missing).toEqual([]);
  });

  it("names the facts that are still missing", () => {
    expect(missingFacts(EMPTY_OWNER_FACTS)).toContain("hasEin");
    expect(missingFacts(EMPTY_OWNER_FACTS)).not.toContain("hasUei");
    expect(missingFacts(EMPTY_OWNER_FACTS, { includeSam: true })).toContain("hasUei");
    expect(missingFacts(facts())).toEqual([]);
  });
});

describe("quiz answers in the eligibility screen", () => {
  it("reuses the quiz EIN and UEI answers instead of asking again", () => {
    const merged = factsWithQuizAnswers(facts({ hasEin: null, hasUei: null }), {
      e_ein: true,
      f_uei: false,
    });
    expect(merged.hasEin).toBe(true);
    expect(merged.hasUei).toBe(false);
  });

  it("does not overwrite an answer already saved in the eligibility screen", () => {
    const merged = factsWithQuizAnswers(facts({ hasEin: false, hasUei: true }), {
      e_ein: true,
      f_uei: false,
    });
    expect(merged.hasEin).toBe(false);
    expect(merged.hasUei).toBe(true);
  });
});

describe("EIN from the Vault", () => {
  it("recognizes an EIN letter slot, but not an unrelated document", () => {
    expect(hasEinEvidence(["ein"])).toBe(true);
    expect(hasEinEvidence(["EIN-Letter"])).toBe(true);
    expect(hasEinEvidence(["photo_id"])).toBe(false);
    expect(hasEinEvidence(["legal_tax"])).toBe(false);
    expect(hasEinEvidence([])).toBe(false);
  });

  it("sets yes only when the answer is unknown and an EIN letter exists", () => {
    const unknown = factsWithVaultEin({ ...EMPTY_OWNER_FACTS, hasEin: null }, true);
    expect(unknown.facts.hasEin).toBe(true);
    expect(unknown.fromVault).toBe(true);

    const savedNo = factsWithVaultEin({ ...EMPTY_OWNER_FACTS, hasEin: false }, true);
    expect(savedNo.facts.hasEin).toBe(false);
    expect(savedNo.fromVault).toBe(false);

    const noDocument = factsWithVaultEin({ ...EMPTY_OWNER_FACTS, hasEin: null }, false);
    expect(noDocument.facts.hasEin).toBeNull();
    expect(noDocument.fromVault).toBe(false);
  });
});

describe("saved facts", () => {
  it("reads what the profile can answer and never invents an EIN or a UEI", () => {
    const fromProfile = factsFromProfile({
      entity_type: "LLC",
      location: "Des Moines, IA 50309",
      employee_count: 4,
      months_in_business: 38,
      demographics: ["women-owned"],
    });
    expect(fromProfile.state).toBe("IA");
    expect(fromProfile.city).toBe("Des Moines");
    expect(fromProfile.yearsInBusiness).toBe(3);
    expect(fromProfile.ownerType).toBe("woman");
    expect(fromProfile.hasEin).toBeNull();
    expect(fromProfile.hasUei).toBeNull();
  });

  it("reads an EIN and UEI the Vault wrote to the profile", () => {
    const fromProfile = factsFromProfile({
      entity_type: "LLC",
      ein: "12-3456789",
      uei: "ABCDEFGHIJKL",
    });
    expect(fromProfile.hasEin).toBe(true);
    expect(fromProfile.hasUei).toBe(true);
  });

  it("advances profile months and saved screen answers as time passes", () => {
    const now = new Date("2027-01-13T15:00:00.000Z");
    const fromProfile = factsFromProfile(
      { months_in_business: 1, created_at: "2026-12-13T15:00:00.000Z" },
      now,
    );
    expect(fromProfile.monthsInBusiness).toBe(2);
    expect(fromProfile.yearsInBusiness).toBe(0);

    const saved = factsFromSaved(
      { months_in_business: 0, created_at: "2026-12-13T15:00:00.000Z" },
      { yearsInBusiness: 1, monthsInBusiness: 12, monthsInBusinessAsOf: "2026-12-13" },
      now,
    );
    expect(saved.monthsInBusiness).toBe(13);
    expect(saved.yearsInBusiness).toBe(1);
  });

  it("writes the day an age answer was saved", () => {
    const saved = savedFacts(
      { ...EMPTY_OWNER_FACTS, yearsInBusiness: 2, monthsInBusiness: 24 },
      new Date("2026-12-21T12:00:00Z"),
    );
    expect(saved["monthsInBusinessAsOf"]).toBe("2026-12-21");
  });

  it("lays saved answers over the profile facts", () => {
    const merged = factsFromSaved(
      { entity_type: "LLC", location: "Des Moines, IA 50309", months_in_business: 12 },
      { hasEin: true, hasUei: false, ownerType: "veteran", yearsInBusiness: 2, city: "Ames" },
    );
    expect(merged.hasEin).toBe(true);
    expect(merged.hasUei).toBe(false);
    expect(merged.ownerType).toBe("veteran");
    expect(merged.yearsInBusiness).toBe(2);
    expect(merged.city).toBe("Ames");
    expect(merged.state).toBe("IA");
  });
});

describe("eligibility screen, new published rules", () => {
  it("blocks a city-limited program outside its city", () => {
    const verdict = screenEligibility(facts({ city: "Des Moines" }), {
      title: "Nashville storefront grant",
      cities: ["Nashville"],
    });
    expect(verdict.status).toBe("blocked");
    expect(verdict.reason).toContain("Nashville");
    expect(verdict.reason).toContain("Des Moines");
  });

  it("accepts a city-limited program in the owner's city", () => {
    expect(
      screenEligibility(facts({ city: "Nashville" }), {
        title: "Nashville storefront grant",
        cities: ["Nashville"],
      }).status,
    ).toBe("eligible");
  });

  it("asks for the city when the program is city-limited", () => {
    const verdict = screenEligibility(facts({ city: "" }), {
      title: "Nashville storefront grant",
      cities: ["Nashville"],
    });
    expect(verdict.status).toBe("unknown");
    expect(verdict.missing).toContain("city");
  });

  it("matches a county-limited program by county and blocks another county", () => {
    const linn = { title: "County growth grant", counties: ["Linn County"] };
    expect(
      screenEligibility(facts({ city: "Cedar Rapids", county: "Linn County" }), linn).status,
    ).toBe("eligible");
    expect(
      screenEligibility(facts({ city: "St. Louis", county: "St. Louis County" }), linn).status,
    ).toBe("blocked");
    const missing = screenEligibility(facts({ city: "Cedar Rapids", county: "" }), linn);
    expect(missing.status).toBe("unknown");
    expect(missing.missing).toContain("county");
    expect(
      screenEligibility(facts({ city: "St. Louis" }), { title: "City", cities: ["St. Louis"] })
        .status,
    ).toBe("eligible");
    expect(
      screenEligibility(facts({ city: "New York" }), { title: "City", cities: ["York"] }).status,
    ).toBe("blocked");
    expect(
      screenEligibility(facts({ city: "New York City" }), { title: "City", cities: ["New York"] })
        .status,
    ).toBe("eligible");
  });

  it("matches a city-or-county program by either place and asks for the missing other place", () => {
    const program = {
      title: "Local growth grant",
      cities: ["Jefferson"],
      counties: ["Greene County"],
    };
    expect(
      screenEligibility(facts({ city: "Jefferson", county: "Greene County" }), program).status,
    ).toBe("eligible");
    expect(
      screenEligibility(facts({ city: "Grand Junction", county: "Greene County" }), program).status,
    ).toBe("eligible");
    const needCounty = screenEligibility(facts({ city: "Grand Junction", county: "" }), program);
    expect(needCounty.status).toBe("unknown");
    expect(needCounty.missing).toContain("county");
    const needCity = screenEligibility(facts({ city: "", county: "Scott County" }), program);
    expect(needCity.status).toBe("unknown");
    expect(needCity.missing).toContain("city");
    const outside = screenEligibility(
      facts({ city: "Des Moines", county: "Polk County" }),
      program,
    );
    expect(outside.status).toBe("blocked");
  });

  it("keeps a program that leaves out for-profit businesses out", () => {
    const verdict = screenEligibility(facts(), {
      title: "Nonprofit community fund",
      allowsForProfit: false,
    });
    expect(verdict.status).toBe("blocked");
    expect(verdict.reason).toContain("for-profit");
  });

  it("uses exact months for a minimum-age rule", () => {
    expect(
      screenEligibility(facts({ monthsInBusiness: 30 }), {
        title: "Two-year program",
        minMonthsInBusiness: 24,
      }).status,
    ).toBe("eligible");
    expect(
      screenEligibility(facts({ monthsInBusiness: 30 }), {
        title: "Three-year program",
        minMonthsInBusiness: 36,
      }).status,
    ).toBe("blocked");
  });

  it("blocks a business below a minimum employee count", () => {
    expect(
      screenEligibility(facts({ employeeCount: 1 }), {
        title: "Hiring program",
        minEmployees: 2,
      }).status,
    ).toBe("blocked");
  });

  it("does not block a program that publishes no rules", () => {
    expect(screenEligibility(facts(), { title: "General small business grant" }).status).toBe(
      "eligible",
    );
  });
});
