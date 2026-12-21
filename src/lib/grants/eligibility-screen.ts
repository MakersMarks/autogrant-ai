import { parseLocation } from "@/lib/grants-gov/rules";
import { businessStageFromLifecycle } from "@/lib/business-stage";
import {
  isoCalendarDate,
  monthsInBusinessFromProfile,
  monthsSinceSavedAnswer,
} from "@/lib/business-age";
import { SAM_REGISTRATION_UI_VISIBLE } from "./sam-registration";

/**
 * The eligibility screen that runs before a draft.
 *
 * Seven facts decide most small-business rules: legal entity, EIN, years in
 * business, employees, state and city, owner type, and a SAM.gov UEI. The
 * answers are saved once on the account (auth user metadata) and reused for
 * every program. A program is blocked only on a rule it actually publishes; a
 * missing answer never blocks, it asks for the fact.
 */

export type OwnerType = "" | "woman" | "veteran" | "minority" | "none";

export type OwnerFacts = {
  entityType: string;
  hasEin: boolean | null;
  yearsInBusiness: number | null;
  employeeCount: number | null;
  state: string;
  city: string;
  ownerType: OwnerType;
  hasUei: boolean | null;
  /** Precise operating age when the profile states months; never required in the form. */
  monthsInBusiness?: number | null;
  /** Saved business stage, so a pre-launch answer can meet a published operating rule. */
  lifecycleStage?: string;
};

export const EMPTY_OWNER_FACTS: OwnerFacts = {
  entityType: "",
  hasEin: null,
  yearsInBusiness: null,
  employeeCount: null,
  state: "",
  city: "",
  ownerType: "",
  hasUei: null,
  monthsInBusiness: null,
  lifecycleStage: "",
};

export const OWNER_TYPE_OPTIONS: ReadonlyArray<{ value: OwnerType; label: string }> = [
  { value: "", label: "Not stated" },
  { value: "woman", label: "Woman-owned" },
  { value: "veteran", label: "Veteran-owned" },
  { value: "minority", label: "Minority-owned" },
  { value: "none", label: "None of these" },
];

export const OWNER_FACT_LABELS: Record<keyof OwnerFacts, string> = {
  entityType: "legal entity type",
  hasEin: "EIN",
  yearsInBusiness: "years in business",
  employeeCount: "employee count",
  state: "state",
  city: "city",
  ownerType: "owner type",
  hasUei: "SAM.gov UEI",
  monthsInBusiness: "months in business",
  lifecycleStage: "business stage",
};

/** The published rules a program carries, when the data states them. */
export type ScreenProgram = {
  title: string;
  /** A federal notice: applying needs an active SAM.gov registration (UEI). */
  federal?: boolean;
  /** State codes the program is limited to; empty or missing means nationwide. */
  states?: readonly string[];
  /** Cities the program is limited to, when the record names them. */
  cities?: readonly string[];
  /** Published set-asides, e.g. WOSB, Veteran, Minority. */
  setAsides?: readonly string[];
  /** Entity labels the program accepts, when it names them. */
  allowedEntityTypes?: readonly string[];
  /** A published cap on years in business or employees. */
  maxYearsInBusiness?: number;
  minMonthsInBusiness?: number;
  /** The program states the Applicant must already be operating. */
  requiresOperatingBusiness?: boolean;
  maxEmployees?: number;
  minEmployees?: number;
  /** False when the published applicant list leaves out for-profit businesses. */
  allowsForProfit?: boolean;
  /** The program states that a UEI or EIN is required. */
  requiresUei?: boolean;
  requiresEin?: boolean;
};

export type EligibilityVerdict = {
  status: "eligible" | "blocked" | "unknown";
  /** One plain sentence the owner can act on. */
  reason: string;
  /** Facts the screen still needs before it can answer. */
  missing: Array<keyof OwnerFacts>;
  /** Short code for a block, so analytics can count the cause without the sentence. */
  code?: string;
};

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
  DC: "District of Columbia",
};

export function stateName(code: string): string {
  return STATE_NAMES[code.trim().toUpperCase()] ?? code.trim().toUpperCase();
}

const US_STATE = /^[A-Z]{2}$/u;

/** State code from a saved location line, or "" when it is not a US state. */
export function stateCodeFromLocation(location: string): string {
  const parts = location
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const last = parts.at(-1) ?? "";
  const zipMatch = /^([A-Za-z]{2})\s+\d{5}(?:-\d{4})?$/u.exec(last);
  const candidate = (zipMatch?.[1] ?? last).toUpperCase();
  return US_STATE.test(candidate) ? candidate : "";
}

function ownerNeeds(setAside: string): OwnerType | null {
  if (/wosb|women|woman|female/iu.test(setAside)) return "woman";
  if (/veteran|sdvosb|vosb/iu.test(setAside)) return "veteran";
  // HUBZone is a place test, not an owner test: it must never be read as a
  // minority set-aside. Location rules the profile cannot confirm do not block.
  if (/minority|8\(a\)|tribal/iu.test(setAside)) return "minority";
  return null;
}

function ownerLabel(owner: OwnerType): string {
  if (owner === "woman") return "woman-owned";
  if (owner === "veteran") return "veteran-owned";
  if (owner === "minority") return "minority-owned";
  return "this owner type";
}

/**
 * The verdict. A published rule that the saved facts contradict blocks the
 * program; a rule the facts cannot answer yet returns "unknown" and asks for
 * exactly those answers. Nothing is inferred from a missing field.
 */
export function screenEligibility(
  facts: OwnerFacts,
  program: ScreenProgram,
  options: { includeSam?: boolean } = {},
): EligibilityVerdict {
  const includeSam = options.includeSam ?? SAM_REGISTRATION_UI_VISIBLE;
  const missing: Array<keyof OwnerFacts> = [];
  if (program.allowsForProfit === false) {
    return {
      status: "blocked",
      reason: "This program does not accept for-profit businesses.",
      missing: [],
      code: "not_for_profit",
    };
  }

  const preLaunch =
    typeof facts.lifecycleStage === "string" &&
    businessStageFromLifecycle(facts.lifecycleStage) === "pre_launch";
  if (program.requiresOperatingBusiness && preLaunch) {
    return {
      status: "blocked",
      reason:
        "This program requires an actively operating business. Apply in a future round once you have launched.",
      missing: [],
      code: "requires_operating_business",
    };
  }

  const state = facts.state.trim().toUpperCase();
  const scoped = (program.states ?? []).filter(
    (code) => Boolean(code) && code.toUpperCase() !== "ALL",
  );

  if (scoped.length && !state) missing.push("state");
  if (scoped.length && state && !scoped.some((code) => code.toUpperCase() === state)) {
    return {
      status: "blocked",
      reason: `Limited to ${scoped.map(stateName).join(", ")}. Your business is in ${stateName(state)}.`,
      missing: [],
      code: "state_limit",
    };
  }

  const cities = (program.cities ?? []).map((city) => city.trim().toLowerCase()).filter(Boolean);
  if (cities.length) {
    const home = facts.city.trim().toLowerCase();
    if (!home) missing.push("city");
    else if (!cities.some((city) => home === city || home.includes(city))) {
      return {
        status: "blocked",
        reason: `Limited to ${cities.map((city) => city.replace(/\b\w/gu, (letter) => letter.toUpperCase())).join(", ")}. Your business is in ${facts.city.trim()}.`,
        missing: [],
        code: "city_limit",
      };
    }
  }

  for (const setAside of program.setAsides ?? []) {
    const needed = ownerNeeds(setAside);
    if (!needed) continue;
    if (!facts.ownerType) {
      missing.push("ownerType");
      continue;
    }
    if (facts.ownerType !== needed) {
      return {
        status: "blocked",
        reason: `This program is for ${ownerLabel(needed)} businesses only.`,
        missing: [],
        code: "owner_set_aside",
      };
    }
  }

  if (program.allowedEntityTypes?.length && !facts.entityType.trim()) {
    missing.push("entityType");
  } else if (program.allowedEntityTypes?.length) {
    const allowed = program.allowedEntityTypes.map((value) => value.toLowerCase());
    if (!allowed.includes(facts.entityType.trim().toLowerCase())) {
      return {
        status: "blocked",
        reason: `The program accepts ${program.allowedEntityTypes.join(", ")}; your entity is ${facts.entityType}.`,
        missing: [],
        code: "entity_type",
      };
    }
  }

  if (program.maxYearsInBusiness !== undefined) {
    if (facts.yearsInBusiness === null) missing.push("yearsInBusiness");
    else if (facts.yearsInBusiness > program.maxYearsInBusiness) {
      return {
        status: "blocked",
        reason: `The program is for businesses ${program.maxYearsInBusiness} years old or younger.`,
        missing: [],
        code: "too_old",
      };
    }
  }

  if (program.minMonthsInBusiness !== undefined) {
    const months =
      facts.monthsInBusiness ??
      (facts.yearsInBusiness === null ? null : facts.yearsInBusiness * 12);
    if (preLaunch) {
      return {
        status: "blocked",
        reason: `This program requires a business that has operated for at least ${program.minMonthsInBusiness} months. Apply in a future round once you have launched.`,
        missing: [],
        code: "too_new",
      };
    }
    if (months === null) missing.push("yearsInBusiness");
    else if (months < program.minMonthsInBusiness) {
      return {
        status: "blocked",
        reason: `The program is for businesses open at least ${program.minMonthsInBusiness} months.`,
        missing: [],
        code: "too_new",
      };
    }
  }

  if (program.minEmployees !== undefined) {
    if (facts.employeeCount === null) missing.push("employeeCount");
    else if (facts.employeeCount < program.minEmployees) {
      return {
        status: "blocked",
        reason: `The program is for businesses with at least ${program.minEmployees} employees.`,
        missing: [],
        code: "too_few_employees",
      };
    }
  }

  if (program.maxEmployees !== undefined) {
    if (facts.employeeCount === null) missing.push("employeeCount");
    else if (facts.employeeCount > program.maxEmployees) {
      return {
        status: "blocked",
        reason: `The program is for businesses with ${program.maxEmployees} employees or fewer.`,
        missing: [],
        code: "too_many_employees",
      };
    }
  }

  if (includeSam) {
    if ((program.requiresUei || program.federal) && facts.hasUei === null) missing.push("hasUei");
    if (program.requiresUei && facts.hasUei === false) {
      return {
        status: "blocked",
        reason: "The program needs an active SAM.gov registration (UEI).",
        missing: [],
        code: "needs_uei",
      };
    }
  }

  if (program.requiresEin && facts.hasEin === null) missing.push("hasEin");
  if (program.requiresEin && facts.hasEin === false) {
    return {
      status: "blocked",
      reason: "The program needs an EIN.",
      missing: [],
      code: "needs_ein",
    };
  }

  if (missing.length) {
    const unique = [...new Set(missing)];
    return {
      status: "unknown",
      reason: `Answer ${unique.map((key) => OWNER_FACT_LABELS[key]).join(", ")} to check this program.`,
      missing: unique,
    };
  }

  return {
    status: "eligible",
    reason: "No published rule you entered rules you out.",
    missing: [],
  };
}

/** What the screen can read from a saved profile row, without inventing values. */
export function factsFromProfile(
  profile: Record<string, unknown> | null | undefined,
  now: Date = new Date(),
): OwnerFacts {
  if (!profile) return EMPTY_OWNER_FACTS;
  const number = (value: unknown): number | null => {
    if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
    if (typeof value !== "string" || !value.trim()) return null;
    const parsed = Number(value.replace(/[^0-9.]/gu, ""));
    return Number.isFinite(parsed) ? parsed : null;
  };
  const months = monthsInBusinessFromProfile(profile, now);
  // The Vault writes the EIN and UEI it reads into these profile columns. A
  // saved value is proof the business has the number, so the screen does not
  // ask the same question again.
  const ein = String(profile["ein"] ?? "").trim();
  const uei = String(profile["uei"] ?? "").trim();
  const place = parseLocation(String(profile["location"] ?? ""));
  const demographics = Array.isArray(profile["demographics"])
    ? (profile["demographics"] as unknown[]).map((item) => String(item).toLowerCase())
    : [];
  const ownerType: OwnerType = demographics.some((item) => /women|woman|female/.test(item))
    ? "woman"
    : demographics.some((item) => /veteran/.test(item))
      ? "veteran"
      : demographics.some((item) => /minority/.test(item))
        ? "minority"
        : "";
  return {
    entityType: String(profile["entity_type"] ?? ""),
    hasEin: ein ? true : null,
    yearsInBusiness: months === null ? null : Math.floor(months / 12),
    employeeCount: number(profile["employee_count"]),
    state: place.stateCode,
    city: place.city,
    ownerType,
    hasUei: uei ? true : null,
    monthsInBusiness: months,
    lifecycleStage: String(profile["lifecycle_stage"] ?? ""),
  };
}

/** The saved answers, merged over the profile facts. Saved values win. */
export function factsFromSaved(
  profile: Record<string, unknown> | null | undefined,
  saved: unknown,
  now: Date = new Date(),
): OwnerFacts {
  const base = factsFromProfile(profile, now);
  if (!saved || typeof saved !== "object") return base;
  const input = saved as Record<string, unknown>;
  const bool = (value: unknown) => (typeof value === "boolean" ? value : null);
  const number = (value: unknown) => {
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };
  const owner = String(input["ownerType"] ?? "");
  const ownerType: OwnerType = ["woman", "veteran", "minority", "none"].includes(owner)
    ? (owner as OwnerType)
    : base.ownerType;
  const savedYears = number(input["yearsInBusiness"]);
  const savedMonths = number(input["monthsInBusiness"]);
  const asOf = input["monthsInBusinessAsOf"];
  const agedSaved =
    savedMonths !== null
      ? monthsSinceSavedAnswer(savedMonths, asOf, now)
      : savedYears !== null
        ? monthsSinceSavedAnswer(savedYears * 12, asOf, now)
        : null;
  const profileAnchored = Boolean(profile?.["created_at"] || profile?.["formation_date"]);
  const useAgedSaved = agedSaved !== null && (asOf !== undefined || !profileAnchored);
  const useProfileMonths =
    !useAgedSaved && base.monthsInBusiness !== null && (profileAnchored || agedSaved === null);
  const months =
    (useAgedSaved
      ? agedSaved
      : useProfileMonths
        ? base.monthsInBusiness
        : (agedSaved ?? base.monthsInBusiness ?? (savedYears === null ? null : savedYears * 12))) ??
    null;
  const years = useAgedSaved
    ? Math.floor((agedSaved ?? 0) / 12)
    : useProfileMonths
      ? Math.floor((base.monthsInBusiness ?? 0) / 12)
      : (savedYears ?? base.yearsInBusiness);
  return {
    entityType: String(input["entityType"] ?? "") || base.entityType,
    hasEin: bool(input["hasEin"]) ?? base.hasEin,
    yearsInBusiness: years,
    employeeCount: number(input["employeeCount"]) ?? base.employeeCount,
    state:
      String(input["state"] ?? "")
        .trim()
        .toUpperCase() || base.state,
    city: String(input["city"] ?? "").trim() || base.city,
    ownerType,
    hasUei: bool(input["hasUei"]) ?? base.hasUei,
    monthsInBusiness: months,
    ...(base.lifecycleStage ? { lifecycleStage: base.lifecycleStage } : {}),
  };
}

/** The value saved on the account, with the day its age answer was recorded. */
export function savedFacts(facts: OwnerFacts, now: Date = new Date()): Record<string, unknown> {
  const hasAge = facts.monthsInBusiness !== null || facts.yearsInBusiness !== null;
  return {
    ...facts,
    ...(hasAge ? { monthsInBusinessAsOf: isoCalendarDate(now) } : {}),
  };
}

const EIN_EVIDENCE_KEYS = new Set(["ein", "ein_letter"]);

/** True when the Vault holds an EIN letter, so the yes/no can be answered. */
export function hasEinEvidence(evidenceIds: readonly string[]): boolean {
  return evidenceIds.some((id) =>
    EIN_EVIDENCE_KEYS.has(
      id
        .trim()
        .toLowerCase()
        .replace(/[\s-]+/gu, "_"),
    ),
  );
}

/** Set the EIN answer to yes only when it is unknown and the Vault proves it. */
/**
 * The quiz already asks about an EIN and a UEI. Reuse those answers instead of
 * asking the same question again in the eligibility screen. A saved answer wins.
 */
export function factsWithQuizAnswers(
  facts: OwnerFacts,
  quiz: Readonly<Record<string, unknown>>,
): OwnerFacts {
  const hasEin =
    facts.hasEin === null && typeof quiz["e_ein"] === "boolean" ? quiz["e_ein"] : facts.hasEin;
  const hasUei =
    facts.hasUei === null && typeof quiz["f_uei"] === "boolean" ? quiz["f_uei"] : facts.hasUei;
  return hasEin === facts.hasEin && hasUei === facts.hasUei ? facts : { ...facts, hasEin, hasUei };
}

export function factsWithVaultEin(
  facts: OwnerFacts,
  hasEinDocument: boolean,
): { facts: OwnerFacts; fromVault: boolean } {
  if (!hasEinDocument || facts.hasEin !== null) return { facts, fromVault: false };
  return { facts: { ...facts, hasEin: true }, fromVault: true };
}

export function missingFacts(
  facts: OwnerFacts,
  options: { includeSam?: boolean } = {},
): Array<keyof OwnerFacts> {
  const includeSam = options.includeSam ?? SAM_REGISTRATION_UI_VISIBLE;
  const missing: Array<keyof OwnerFacts> = [];
  if (!facts.entityType.trim()) missing.push("entityType");
  if (facts.hasEin === null) missing.push("hasEin");
  if (facts.yearsInBusiness === null) missing.push("yearsInBusiness");
  if (facts.employeeCount === null) missing.push("employeeCount");
  if (!facts.state) missing.push("state");
  if (!facts.city) missing.push("city");
  if (!facts.ownerType) missing.push("ownerType");
  if (includeSam && facts.hasUei === null) missing.push("hasUei");
  return missing;
}
