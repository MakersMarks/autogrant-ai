import { describe, expect, it } from "vitest";

import {
  EMPTY_ELIGIBILITY_FACTS,
  answeredEligibilityFacts,
  eligibilityFactUpdate,
  eligibilityFactsFromProfile,
  eligibilityMonthsUpdate,
  hasEligibilityFacts,
  incomeBandLabel,
  profileSupportsEligibilityFacts,
} from "@/lib/grants/eligibility-facts";

describe("profile eligibility facts", () => {
  it("reads the saved values and treats a missing one as unknown, not zero", () => {
    expect(
      eligibilityFactsFromProfile({
        employee_count: 3,
        months_in_business: 8,
        annual_revenue: 0,
        income_band: "lmi",
      }),
    ).toEqual({ employeeCount: 3, monthsInBusiness: 8, annualRevenue: 0, incomeBand: "lmi" });

    expect(
      eligibilityFactsFromProfile({ employee_count: null, annual_revenue: "$12,000" }),
    ).toEqual({
      employeeCount: null,
      monthsInBusiness: null,
      annualRevenue: 12000,
      incomeBand: "",
    });

    expect(eligibilityFactsFromProfile(null)).toEqual(EMPTY_ELIGIBILITY_FACTS);
  });

  it("ignores negative, blank and unrecognized values", () => {
    expect(
      eligibilityFactsFromProfile({
        employee_count: -2,
        months_in_business: "",
        annual_revenue: "  ",
        income_band: "maybe",
      }),
    ).toEqual(EMPTY_ELIGIBILITY_FACTS);
  });

  it("offers the inputs only once the row has all four columns", () => {
    expect(profileSupportsEligibilityFacts({ id: "1", employee_count: 0 })).toBe(false);
    expect(
      profileSupportsEligibilityFacts({
        employee_count: 0,
        months_in_business: 0,
        annual_revenue: 0,
        income_band: null,
      }),
    ).toBe(true);
    expect(profileSupportsEligibilityFacts(null)).toBe(false);
  });

  it("clears an unknown fact instead of writing a guess", () => {
    expect(
      eligibilityFactUpdate({
        employeeCount: 0,
        monthsInBusiness: null,
        annualRevenue: 0,
        incomeBand: "",
      }),
    ).toEqual({
      employee_count: 0,
      months_in_business: null,
      annual_revenue: 0,
      income_band: null,
    });
  });

  it("describes the income band without implying a certification", () => {
    expect(incomeBandLabel("lmi")).toMatch(/self-reported/);
    expect(incomeBandLabel("")).toBe("Not stated");
    expect(hasEligibilityFacts(EMPTY_ELIGIBILITY_FACTS)).toBe(false);
    expect(hasEligibilityFacts({ ...EMPTY_ELIGIBILITY_FACTS, incomeBand: "lmi" })).toBe(true);
  });

  it("does not report database default zeros as measured facts", () => {
    expect(
      hasEligibilityFacts({
        employeeCount: 0,
        monthsInBusiness: 0,
        annualRevenue: 0,
        incomeBand: "",
      }),
    ).toBe(false);
  });

  it("advances saved months from the account creation date", () => {
    const idFacts = eligibilityFactsFromProfile(
      {
        months_in_business: 1,
        created_at: "2026-12-13T15:00:00.000Z",
      },
      new Date("2027-01-13T15:00:00.000Z"),
    );
    expect(idFacts.monthsInBusiness).toBe(2);
  });

  it("keeps the existing anchor when the current age is saved again", () => {
    const now = new Date("2027-01-13T15:00:00.000Z");
    const row = {
      months_in_business: 1,
      created_at: "2026-12-13T15:00:00.000Z",
      formation_date: null,
    };
    expect(eligibilityMonthsUpdate(row, 2, now)).toEqual({ months_in_business: 1 });
  });

  it("turns an edited month count into a start date and clears it with a blank", () => {
    const now = new Date("2027-01-20T12:00:00.000Z");
    const row = {
      months_in_business: 1,
      created_at: "2026-12-13T15:00:00.000Z",
      formation_date: null,
    };
    expect(eligibilityMonthsUpdate(row, 5, now)).toEqual({
      months_in_business: 5,
      formation_date: "2026-08-20",
    });
    expect(eligibilityMonthsUpdate(row, null, now)).toEqual({
      months_in_business: null,
      formation_date: null,
    });
  });

  it("shows a saved default zero as an unanswered field", () => {
    expect(
      answeredEligibilityFacts({
        employeeCount: 0,
        monthsInBusiness: 0,
        annualRevenue: 0,
        incomeBand: "lmi",
      }),
    ).toEqual({
      employeeCount: null,
      monthsInBusiness: null,
      annualRevenue: null,
      incomeBand: "lmi",
    });
  });
});
