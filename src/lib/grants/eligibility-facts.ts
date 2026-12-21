import {
  monthsInBusinessFromProfile,
  startDateForMonths,
} from "@/lib/business-age";

/**
 * The four facts that decide most small-business eligibility rules — team size,
 * operating tenure, annual revenue and income band — stored on `profiles` as
 * employee_count, months_in_business, annual_revenue and income_band.
 *
 * Profiles are read with `select("*")`, so a database that has not added these
 * columns yet simply returns rows without them. Every reader treats a missing or
 * empty value as unknown and never invents a number. Operating months are read
 * through business-age.ts so they advance with time.
 */
export const ELIGIBILITY_FACT_COLUMNS = {
  employeeCount: "employee_count",
  monthsInBusiness: "months_in_business",
  annualRevenue: "annual_revenue",
  incomeBand: "income_band",
} as const;

export type IncomeBand = "" | "lmi" | "above_lmi";

export const INCOME_BAND_OPTIONS: ReadonlyArray<{ value: IncomeBand; label: string }> = [
  { value: "", label: "Prefer not to say" },
  { value: "lmi", label: "Low or moderate income (at or below 80% AMI)" },
  { value: "above_lmi", label: "Above the low/moderate-income limit" },
];

export type EligibilityFacts = {
  employeeCount: number | null;
  monthsInBusiness: number | null;
  annualRevenue: number | null;
  incomeBand: IncomeBand;
};

export const EMPTY_ELIGIBILITY_FACTS: EligibilityFacts = {
  employeeCount: null,
  monthsInBusiness: null,
  annualRevenue: null,
  incomeBand: "",
};

function factNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value.replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function eligibilityFactsFromProfile(
  row: object | null | undefined,
  now: Date = new Date(),
): EligibilityFacts {
  if (!row) return EMPTY_ELIGIBILITY_FACTS;
  const source = row as Record<string, unknown>;
  const band = source[ELIGIBILITY_FACT_COLUMNS.incomeBand];
  return {
    employeeCount: factNumber(source[ELIGIBILITY_FACT_COLUMNS.employeeCount]),
    monthsInBusiness: monthsInBusinessFromProfile(row, now),
    annualRevenue: factNumber(source[ELIGIBILITY_FACT_COLUMNS.annualRevenue]),
    incomeBand: band === "lmi" || band === "above_lmi" ? band : "",
  };
}

/**
 * The profile update for an operating-months edit. Saving the same current age
 * keeps the existing anchor, so an ordinary Save never resets the clock. A new
 * number becomes a start date, and clearing the answer clears that date too.
 */
export function eligibilityMonthsUpdate(
  existing: object | null | undefined,
  incoming: number | null,
  now: Date = new Date(),
): { months_in_business: number | null; formation_date?: string | null } {
  const source = (existing ?? {}) as Record<string, unknown>;
  const hasFormationColumn = Object.prototype.hasOwnProperty.call(source, "formation_date");
  if (incoming === null || incoming <= 0) {
    return {
      months_in_business: incoming === null ? null : 0,
      ...(hasFormationColumn ? { formation_date: null } : {}),
    };
  }
  const current = monthsInBusinessFromProfile(source, now);
  if (current !== null && incoming === current) {
    const stored = source["months_in_business"];
    return {
      months_in_business:
        typeof stored === "number" && Number.isFinite(stored) && stored >= 0
          ? Math.round(stored)
          : incoming,
    };
  }
  return {
    months_in_business: incoming,
    ...(hasFormationColumn ? { formation_date: startDateForMonths(incoming, now) } : {}),
  };
}

/** True once the database row carries all four columns, so the inputs can appear. */
export function profileSupportsEligibilityFacts(row: object | null | undefined): boolean {
  if (!row) return false;
  return Object.values(ELIGIBILITY_FACT_COLUMNS).every((column) => column in row);
}

/**
 * The row update. An unknown fact clears its column instead of storing a guess,
 * and an unanswered income band is null rather than an empty string.
 */
export function eligibilityFactUpdate(facts: EligibilityFacts): {
  employee_count: number | null;
  months_in_business: number | null;
  annual_revenue: number | null;
  income_band: IncomeBand | null;
} {
  return {
    employee_count: facts.employeeCount,
    months_in_business: facts.monthsInBusiness,
    annual_revenue: facts.annualRevenue,
    income_band: facts.incomeBand === "" ? null : facts.incomeBand,
  };
}

/** A saved 0 from a column default is not an answer; the form shows it as blank. */
export function answeredEligibilityFacts(facts: EligibilityFacts): EligibilityFacts {
  return {
    employeeCount: facts.employeeCount && facts.employeeCount > 0 ? facts.employeeCount : null,
    monthsInBusiness:
      facts.monthsInBusiness && facts.monthsInBusiness > 0 ? facts.monthsInBusiness : null,
    annualRevenue: facts.annualRevenue && facts.annualRevenue > 0 ? facts.annualRevenue : null,
    incomeBand: facts.incomeBand,
  };
}

export function hasEligibilityFacts(facts: EligibilityFacts): boolean {
  const answered = answeredEligibilityFacts(facts);
  return (
    answered.employeeCount !== null ||
    answered.monthsInBusiness !== null ||
    answered.annualRevenue !== null ||
    answered.incomeBand !== ""
  );
}

export function incomeBandLabel(band: IncomeBand): string {
  if (band === "lmi") return "Low or moderate income (self-reported)";
  if (band === "above_lmi") return "Above the low/moderate-income limit (self-reported)";
  return "Not stated";
}
