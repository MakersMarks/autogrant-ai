// Pure, testable rules for the live Grants.gov feed.
export type LiveGrant = {
  id: string;
  number: string;
  title: string;
  agency: string;
  openDate: string;
  closeDate: string;
  daysLeft: number | null;
  awardCeiling: number | null;
  awardFloor: number | null;
  numberOfAwards: number | null;
  eligibility: string[];
  categories: string[];
  url: string;
  matchedKeyword?: string;
  grantTier?: "Federal" | "State" | "Local" | "Foundation";
  geographicRestriction?: "national" | "state" | "county" | "city" | "rural" | "hubzone";
  naicsCodes?: string[];
  setAsides?: string[];
  costSharePercentage?: number | null;
  prerequisites?: string[];
  historicalApplicantCount?: number;
  historicalAwards?: number;
  description?: string;
  eligibilityNotes?: string;
};

const MINORITY_GROUP_TAGS = new Set([
  "black_owned",
  "hispanic_owned",
  "asian_owned",
  "pacific_islander_owned",
  "indigenous_owned",
  "mena_owned",
]);

function canonicalDemographicTag(tag: string): string {
  const value = tag.toLowerCase().replace(/[_-]+/g, " ").trim();
  if (/black|african diaspora|african american/.test(value)) return "black_owned";
  if (/hispanic|latino/.test(value)) return "hispanic_owned";
  if (/asian/.test(value)) return "asian_owned";
  if (/pacific islander|native hawaiian/.test(value)) return "pacific_islander_owned";
  if (/indigenous|native american|alaska native|tribal/.test(value)) return "indigenous_owned";
  if (/middle eastern|north african|mena/.test(value)) return "mena_owned";
  if (/minority|underrepresented/.test(value)) return "minority_owned";
  if (/immigrant|refugee|first generation/.test(value)) return "immigrant_owned";
  if (/women owned|woman owned|female|wosb/.test(value)) return "women_owned";
  if (/lgbtq/.test(value)) return "lgbtq_owned";
  if (/veteran/.test(value)) return "veteran_owned";
  if (/disability|disabled founder/.test(value)) return "disability_owned";
  if (/rural/.test(value)) return "rural_business";
  if (/hubzone|opportunity zone|low income/.test(value)) return "hubzone_or_low_income";
  return value.replace(/\s+/g, "_");
}

export function demographicRequirementMatches(
  requiredTags: readonly string[],
  profileTags: readonly string[],
): boolean {
  const normalizedProfileTags = new Set(profileTags.map(canonicalDemographicTag));
  return requiredTags.some((tag) => {
    const required = canonicalDemographicTag(tag);
    if (normalizedProfileTags.has(required)) return true;
    return (
      required === "minority_owned" &&
      [...normalizedProfileTags].some((profileTag) => MINORITY_GROUP_TAGS.has(profileTag))
    );
  });
}

export const ELIGIBILITY_OPTIONS = [
  { value: "23|22|99|25", label: "For-profit & small business (all)" },
  { value: "12|13|99|25", label: "Nonprofits (all)" },
  { value: "", label: "Any eligibility" },
  { value: "23", label: "Small businesses" },
  { value: "22", label: "For-profit (not small business)" },
  { value: "12", label: "Nonprofit 501(c)(3)" },
  { value: "21", label: "Individuals" },
  { value: "07", label: "Native American tribal governments" },
  { value: "06", label: "Public colleges & universities" },
  { value: "25", label: "Others" },
] as const;

/** Parse Grants.gov MM/DD/YYYY. */
export function parseGovDate(s: string | null | undefined): Date | null {
  if (typeof s !== "string") return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s.trim());
  return m ? new Date(Date.UTC(+m[3]!, +m[1]! - 1, +m[2]!)) : null;
}

export function daysUntil(close: string | null | undefined, now = new Date()): number | null {
  const d = parseGovDate(close);
  if (!d) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((d.getTime() - today) / 86400000);
}

/** Last Chance = closes within 2–7 days (inclusive). */
export function isLastChance(days: number | null): boolean {
  return days !== null && days >= 2 && days <= 7;
}

export type GrantAwardScaleSignal = "award_ceiling_at_most_100k" | "at_least_10_awards_listed";

/** Funding-scale indicators only; Grants.gov listings here do not report applicant counts or win rates. */
export function grantAwardScaleSignals(
  g: Pick<LiveGrant, "awardCeiling" | "numberOfAwards">,
): GrantAwardScaleSignal[] {
  const signals: GrantAwardScaleSignal[] = [];
  if (g.awardCeiling !== null && g.awardCeiling > 0 && g.awardCeiling <= 100_000) {
    signals.push("award_ceiling_at_most_100k");
  }
  if ((g.numberOfAwards ?? 0) >= 10) signals.push("at_least_10_awards_listed");
  return signals;
}

export function matchesAmount(
  g: Pick<LiveGrant, "awardCeiling">,
  min: number,
  max: number,
): boolean {
  if (!min && !max) return true;
  if (g.awardCeiling === null) return false;
  return (!min || g.awardCeiling >= min) && (!max || g.awardCeiling <= max);
}

export function interleaveUniqueSearchResults<T>(
  resultSets: readonly (readonly T[])[],
  getId: (result: T) => string | null,
  limit: number,
): T[] {
  const selected: T[] = [];
  const seen = new Set<string>();
  const maxRows = Math.max(0, Math.floor(limit));
  for (let index = 0; selected.length < maxRows; index += 1) {
    let foundAtIndex = false;
    for (const resultSet of resultSets) {
      const result = resultSet[index];
      if (result === undefined) continue;
      foundAtIndex = true;
      const id = getId(result);
      if (id === null || seen.has(id)) continue;
      seen.add(id);
      selected.push(result);
      if (selected.length >= maxRows) break;
    }
    if (!foundAtIndex) break;
  }
  return selected;
}

export function formatMoney(n: number | null): string {
  return n === null || n <= 0 ? "Not listed" : `$${n.toLocaleString("en-US")}`;
}

export function grantUrl(id: string) {
  return `https://www.grants.gov/search-results-detail/${id}`;
}

const STATES: Record<string, string> = {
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
  PR: "Puerto Rico",
  GU: "Guam",
  AS: "American Samoa",
  MP: "Northern Mariana Islands",
  VI: "U.S. Virgin Islands",
  DC: "District of Columbia",
};

function normalizeStateSegment(value: string): string {
  return value
    .toLowerCase()
    .replace(/\./gu, "")
    .replace(/\b\d{5}(?:-\d{4})?\b/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

/** Traditional abbreviations people type: "Tenn.", "Calif.", "D.C.". */
const STATE_ABBREVIATIONS: Record<string, string> = {
  ala: "AL",
  ariz: "AZ",
  ark: "AR",
  calif: "CA",
  colo: "CO",
  conn: "CT",
  del: "DE",
  fla: "FL",
  ga: "GA",
  ill: "IL",
  ind: "IN",
  kan: "KS",
  kans: "KS",
  ky: "KY",
  la: "LA",
  md: "MD",
  mass: "MA",
  mich: "MI",
  minn: "MN",
  miss: "MS",
  mo: "MO",
  mont: "MT",
  neb: "NE",
  nebr: "NE",
  nev: "NV",
  nh: "NH",
  nj: "NJ",
  nm: "NM",
  ny: "NY",
  nc: "NC",
  nd: "ND",
  okla: "OK",
  ore: "OR",
  pa: "PA",
  ri: "RI",
  sc: "SC",
  sd: "SD",
  tenn: "TN",
  tex: "TX",
  vt: "VT",
  va: "VA",
  wash: "WA",
  wva: "WV",
  wis: "WI",
  wyo: "WY",
  dc: "DC",
  pr: "PR",
  gu: "GU",
  mp: "MP",
  vi: "VI",
};

function isStateToken(segment: string): boolean {
  const normalized = normalizeStateSegment(segment);
  return (
    (normalized.length === 2 && Boolean(STATES[normalized.toUpperCase()])) ||
    STATE_NAME_TO_CODE.has(normalized) ||
    STATE_ABBREVIATIONS[normalized] !== undefined
  );
}

const STATE_NAME_ENTRIES = Object.entries(STATES)
  .map(([code, name]) => ({ code, name, normalized: normalizeStateSegment(name) }))
  .sort((a, b) => b.normalized.length - a.normalized.length);
const STATE_NAME_TO_CODE = new Map(
  STATE_NAME_ENTRIES.map((entry) => [entry.normalized, entry.code]),
);

/**
 * Resolve a state from one comma-delimited segment only. Whole-segment matches
 * prevent "Kansas City" becoming Kansas and "Charleston, West Virginia"
 * becoming Virginia. A trailing code or full name is allowed so "Davenport IA"
 * and "Davenport Iowa" both work.
 */
function stateFromSegment(segment: string): string | null {
  const normalized = normalizeStateSegment(segment);
  if (!normalized) return null;
  const upper = normalized.toUpperCase();
  if (upper.length === 2 && STATES[upper]) return STATES[upper]!;
  const exact = STATE_NAME_TO_CODE.get(normalized);
  if (exact) return STATES[exact]!;
  const abbreviated = STATE_ABBREVIATIONS[normalized];
  if (abbreviated) return STATES[abbreviated]!;
  const lastWord = normalized.split(" ").pop() ?? "";
  const trailingAbbreviation = STATE_ABBREVIATIONS[lastWord];
  if (trailingAbbreviation) return STATES[trailingAbbreviation]!;
  const trailingCode = /\b([A-Z]{2})$/u.exec(upper)?.[1];
  if (trailingCode && STATES[trailingCode]) return STATES[trailingCode]!;
  const trailingName = STATE_NAME_ENTRIES.find((entry) =>
    normalized.endsWith(` ${entry.normalized}`),
  );
  return trailingName ? STATES[trailingName.code]! : null;
}

/** Resolve the user's state name from free-text location like "Nashville, TN" or "Des Moines, IA". */
export function stateFromLocation(location: string | null | undefined): string | null {
  if (typeof location !== "string") return null;
  const segments = location
    .trim()
    .split(",")
    .map((segment) => segment.trim())
    .filter(Boolean);
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const state = stateFromSegment(segments[index]!);
    if (state) return state;
  }
  return null;
}

export function stateCodeFromLocation(location: string | null | undefined): string {
  const state = stateFromLocation(location);
  return state ? (Object.entries(STATES).find(([, name]) => name === state)?.[0] ?? "") : "";
}

export type ParsedLocation = {
  city: string;
  stateCode: string;
  stateName: string;
  postalCode: string;
  county: string;
  street: string;
  /** Human-readable "City, State ZIP" used in drafts and on the application cover page. */
  display: string;
};

/**
 * Compare city/county names the way people actually write them: "St. Louis"
 * and "Saint Louis" are the same place, and a trailing "City"/"County" does
 * not change the identity of the place.
 */
export function normalizePlaceName(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value
    .toLowerCase()
    .replace(/&/gu, " and ")
    .replace(/\bst\.?\b/gu, "saint")
    .replace(/\bft\.?\b/gu, "fort")
    .replace(/\bmt\.?\b/gu, "mount")
    .replace(/\b(?:city|county|parish|borough)\b/gu, " ")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

/**
 * Whole-name comparison for city and county restrictions. "York" must not
 * match "New York", while "St. Louis" must match "Saint Louis".
 */
export function placeNameMatches(
  allowed: readonly string[],
  value: string | null | undefined,
): boolean {
  const normalizedValue = normalizePlaceName(value);
  if (!normalizedValue) return false;
  return allowed.some((candidate) => {
    const normalized = normalizePlaceName(candidate);
    return (
      normalized === normalizedValue ||
      normalized.startsWith(`${normalizedValue} `) ||
      normalizedValue.startsWith(`${normalized} `)
    );
  });
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/**
 * Parse one free-text location into the city, state, ZIP, county and street.
 * Profiles store a single `location` string, so every consumer that needs
 * city-level matching (grant filters, scoring, drafts, the ZIP package) uses
 * this parser instead of guessing from the state name alone.
 */
export function parseLocation(location: string | null | undefined): ParsedLocation {
  const raw = typeof location === "string" ? location.trim().replace(/\s+/gu, " ") : "";
  if (!raw) {
    return {
      city: "",
      stateCode: "",
      stateName: "",
      postalCode: "",
      county: "",
      street: "",
      display: "",
    };
  }

  const stateName = stateFromLocation(raw) ?? "";
  const stateCode = stateName
    ? (Object.entries(STATES).find(([, name]) => name === stateName)?.[0] ?? "")
    : "";
  // Use the trailing ZIP, never an earlier five-digit house number or PO box.
  const postalMatches = [...raw.matchAll(/\b\d{5}(?:-\d{4})?\b/gu)];
  const postalCode = postalMatches.at(-1)?.[0] ?? "";

  let working = raw.replace(/\b(?:usa|u\.s\.a\.?|united states(?: of america)?)\b\.?/giu, " ");
  if (postalCode) {
    const postalIndex = working.lastIndexOf(postalCode);
    if (postalIndex >= 0) {
      working = `${working.slice(0, postalIndex)} ${working.slice(postalIndex + postalCode.length)}`;
    }
  }
  working = working
    .replace(/\s+/gu, " ")
    .replace(/^[,\s]+|[,\s]+$/gu, "")
    .trim();

  let county = "";
  const countyMatch =
    /\b([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){0,2}\s+(?:County|Parish|Borough))\b/iu.exec(
      working,
    );
  if (countyMatch?.[1]) {
    county = countyMatch[1].replace(/\s+/gu, " ").trim();
    working = working
      .replace(countyMatch[0], " ")
      .replace(/\s*,\s*,+/gu, ",")
      .replace(/\s+/gu, " ")
      .replace(/^[,\s]+|[,\s]+$/gu, "")
      .trim();
  }

  const stripState = (value: string) => {
    let text = value;
    if (stateName) {
      text = text.replace(new RegExp(`\\b${escapeRegExp(stateName)}\\b\\.?`, "giu"), " ");
    }
    if (stateCode) {
      // Allow "D.C." and "I.A." as well as "DC" and "IA".
      const codePattern = stateCode
        .split("")
        .map((letter) => `${escapeRegExp(letter)}\\.?`)
        .join("");
      text = text.replace(new RegExp(`\\b${codePattern}(?=\\s|$)`, "giu"), " ");
      // Also remove traditional spellings such as "Tenn." or "Calif.".
      const alias = normalizeStateSegment(value).split(" ").pop() ?? "";
      if (STATE_ABBREVIATIONS[alias] === stateCode) {
        text = text.replace(new RegExp(`\\b${escapeRegExp(alias)}\\.?(?=\\s|$)`, "giu"), " ");
      }
    }
    return text
      .replace(/\s+/gu, " ")
      .replace(/^[,\s]+|[,\s]+$/gu, "")
      .trim();
  };

  const parts = working
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length) {
    const last = parts[parts.length - 1]!;
    if (isStateToken(last)) {
      parts.pop();
    } else {
      const stripped = stripState(last);
      if (stripped) parts[parts.length - 1] = stripped;
      else parts.pop();
    }
  }

  let city = "";
  let street = "";
  if (parts.length > 1) {
    city = parts[parts.length - 1]!;
    street = parts.slice(0, -1).join(", ");
  } else if (parts.length === 1) {
    city = parts[0]!;
  }

  const display =
    [city, stateName].filter(Boolean).join(", ") + (postalCode ? ` ${postalCode}` : "");

  return {
    city,
    stateCode,
    stateName,
    postalCode,
    county,
    street,
    display: display.trim() || raw,
  };
}

export function stateNameFromCode(code: string | null | undefined): string {
  if (typeof code !== "string") return "";
  return STATES[code.trim().toUpperCase()] ?? "";
}

/**
 * Build the single saved `location` string from the labeled City / State /
 * Street / ZIP fields. Order is "street, city, state zip" so `parseLocation`
 * can recover every part on the next load.
 */
export function composeLocation(parts: {
  street?: string | null;
  city?: string | null;
  county?: string | null;
  stateCode?: string | null;
  postalCode?: string | null;
}): string {
  const street = (parts.street ?? "").trim();
  const city = (parts.city ?? "").trim();
  const county = (parts.county ?? "").trim();
  const stateName = stateNameFromCode(parts.stateCode);
  const postalCode = (parts.postalCode ?? "").trim();
  const cityState = [city, county, stateName].filter(Boolean).join(", ");
  return [street, cityState].filter(Boolean).join(", ") + (postalCode ? ` ${postalCode}` : "");
}

/**
 * Change one or more location parts while keeping everything the edit form does
 * not show. Settings, onboarding and intake display street, city, county, state
 * and ZIP, so rebuilding the string from those parts would silently drop a
 * county parsed from the saved address and weaken county matching. An explicit
 * county may replace the parsed one; otherwise a state change clears it because
 * a county cannot cross a state line.
 */
export function recomposeLocation(
  location: string | null | undefined,
  parts: {
    street?: string | null;
    city?: string | null;
    county?: string | null;
    stateCode?: string | null;
    postalCode?: string | null;
  },
): string {
  const parsed = parseLocation(location);
  const nextStateCode = parts.stateCode ?? parsed.stateCode;
  const stateChanged =
    Boolean(parsed.stateCode) &&
    (stateCodeFromLocation(nextStateCode) || nextStateCode).toUpperCase() !==
      parsed.stateCode.toUpperCase();
  const county = parts.county !== undefined ? parts.county : stateChanged ? "" : parsed.county;
  return composeLocation({
    street: parts.street ?? parsed.street,
    city: parts.city ?? parsed.city,
    county,
    stateCode: nextStateCode,
    postalCode: parts.postalCode ?? parsed.postalCode,
  });
}

/**
 * A local program title like "City of Des Moines Small Business Grant" names a
 * city. When the applicant's city is known and differs, the listing is not a
 * real match even though the state matches.
 */
export function isOtherCityOnly(
  title: string | null | undefined,
  location: string | null | undefined,
): boolean {
  if (typeof title !== "string" || !title.trim()) return false;
  const city = normalizePlaceName(parseLocation(location).city);
  if (!city) return false;
  const named = /\b(?:city|town|village|borough) of\s+([^,;:()]+)/iu.exec(title)?.[1] ?? "";
  const normalizedNamed = normalizePlaceName(named);
  if (!normalizedNamed) return false;
  // A title such as "City of Davenport Small Business Relief" starts with the
  // city; "City of New York" must not match an applicant in York, PA.
  return !(normalizedNamed === city || normalizedNamed.startsWith(`${city} `));
}

/** Strip place names that contain a state word but are not that state. */
function titleForStateMatching(title: string) {
  return title
    .replace(/\bKansas City\b/giu, "KansasCity")
    .replace(/\bNew York City\b/giu, "New York")
    .replace(/\bWashington,? D\.?C\.?\b/giu, "District of Columbia");
}

/** True when a grant title is restricted to a different named state than the user's. */
export function isOtherStateOnly(
  title: string | null | undefined,
  userState: string | null,
): boolean {
  if (!userState || typeof title !== "string" || !title.trim()) return false;
  const searchableTitle = titleForStateMatching(title);
  const named = Object.values(STATES).filter((s) =>
    new RegExp(`\\b${escapeRegExp(s)}\\b`, "iu").test(searchableTitle),
  );
  if (named.length === 0) return false;
  if (userState === "Virginia" && named.every((s) => s === "West Virginia")) return true;
  return !named.includes(userState);
}

export type EntityMode = "forprofit" | "nonprofit";
export function entityMode(entityType: string | null | undefined): EntityMode {
  if (typeof entityType !== "string") return "forprofit";
  return /non-?profit|501|charit|foundation/i.test(entityType) ? "nonprofit" : "forprofit";
}
export function eligibilityCodesFor(mode: EntityMode): string {
  return mode === "nonprofit" ? "12|13|99|25" : "23|22|99|25";
}

/** Hard gate: only retain grants that explicitly include the user's entity type. */
export function isEntityEligible(
  applicantTypes: string[] | null | undefined,
  mode: EntityMode,
): boolean {
  if (!Array.isArray(applicantTypes) || applicantTypes.length === 0) return false;
  return applicantTypes.some((type) => {
    if (typeof type !== "string") return false;
    const applicantType = type.trim();
    if (!applicantType) return false;
    if (/unrestricted/i.test(applicantType)) return true;
    if (mode === "forprofit") return /small businesses?|for[- ]profit/i.test(applicantType);
    return /non-?profit/i.test(applicantType) && !/other than non-?profit/i.test(applicantType);
  });
}

const TECH =
  /\b(ai|a\.i\.|artificial intelligence|machine learning|software|saas|tech|data|automation|platform|app)\b/i;
const KEYWORD_STOP_WORDS = new Set([
  "about",
  "after",
  "also",
  "and",
  "are",
  "because",
  "been",
  "being",
  "build",
  "business",
  "can",
  "could",
  "create",
  "currently",
  "for",
  "from",
  "have",
  "help",
  "into",
  "its",
  "make",
  "more",
  "need",
  "our",
  "project",
  "provide",
  "should",
  "solution",
  "support",
  "that",
  "their",
  "there",
  "these",
  "this",
  "through",
  "those",
  "will",
  "with",
  "would",
]);

/** Derive a balanced set of profile, demographic, and project keywords (max 5). */
export function scoutKeywords(p: {
  projectName?: string | null;
  industry?: string | null;
  fundingPurpose?: string | null;
  entityType?: string | null;
  problemStatement?: string | null;
  solutionArchitecture?: string | null;
  fundingGoal?: string | null;
  demographics?: readonly string[] | null;
}): string[] {
  const safeProjectName = typeof p.projectName === "string" ? p.projectName : "";
  const safeIndustry = typeof p.industry === "string" ? p.industry : "";
  const safePurpose = typeof p.fundingPurpose === "string" ? p.fundingPurpose : "";
  const safeProblem = typeof p.problemStatement === "string" ? p.problemStatement : "";
  const safeSolution = typeof p.solutionArchitecture === "string" ? p.solutionArchitecture : "";
  const text = `${safeIndustry} ${safePurpose} ${safeProblem} ${safeSolution}`;
  const ind = safeIndustry
    .trim()
    .replace(/[^\w\s&-]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 60);
  const purpose = safePurpose
    .trim()
    .replace(/[^\w\s&-]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 60);
  const intent = `${safeProblem} ${safeSolution}`.toLowerCase();
  const demographicKeywords: string[] = [];
  const demographicPatterns: Array<[RegExp, string[]]> = [
    [/black|african diaspora/, ["Black-owned small business grants", "minority business grants"]],
    [/hispanic|latino/, ["Hispanic-owned small business grants"]],
    [/asian/, ["Asian-owned small business grants"]],
    [/pacific islander|native hawaiian/, ["Native Hawaiian and Pacific Islander business grants"]],
    [
      /indigenous|native american|alaska native|tribal/,
      ["Native American and tribal business grants"],
    ],
    [/middle eastern|north african|mena/, ["MENA entrepreneur grants"]],
    [/immigrant|refugee|first generation/, ["immigrant entrepreneur grants"]],
    [/women owned|woman owned|female|wosb/, ["women-owned small business grants"]],
    [/lgbtq/, ["LGBTQ-owned small business grants"]],
    [/veteran/, ["veteran-owned small business grants"]],
    [/disability|disabled founder/, ["disability-owned small business grants"]],
    [/rural/, ["rural small business grants"]],
    [/hubzone/, ["HUBZone small business grants"]],
    [/opportunity zone|low income|lmi/, ["LMI and Opportunity Zone small business grants"]],
    [/sedi/, ["SEDI small business grants"]],
    [
      /minority|underrepresented|underserved/,
      ["minority business grants", "underserved small business grants"],
    ],
  ];
  for (const tag of p.demographics ?? []) {
    const normalized = tag.toLowerCase().replace(/[_-]+/g, " ");
    const match = demographicPatterns.find(([pattern]) => pattern.test(normalized));
    if (match) demographicKeywords.push(...match[1]);
  }
  const intentPhrases = [
    "commercial kitchen",
    "kitchen equipment",
    "oral history",
    "performing arts",
    "mineral exploration",
    "industrial machinery",
    "clean extraction",
    "youth mentorship",
    "veteran recognition",
    "supply chain",
    "community impact",
    "business council",
  ];
  const matchedIntentPhrases = intentPhrases.filter((phrase) => intent.includes(phrase));

  const domainKeywords: string[] = [];
  if (/\b(food|hospitality|restaurant|cater|kitchen|agriculture)\b/i.test(text)) {
    domainKeywords.push("food service", "kitchen equipment", "agriculture", "supply chain");
  } else if (/\b(mining|mineral|industrial|extraction)\b/i.test(text)) {
    domainKeywords.push(
      "mineral exploration",
      "industrial machinery",
      "clean extraction",
      "export",
    );
  } else if (/\b(arts?|humanities|cultural|oral history|performing)\b/i.test(text)) {
    domainKeywords.push("cultural preservation", "performing arts", "youth mentorship");
  }

  const anchors = `${safeProjectName} ${safeProblem} ${safeSolution}`
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/u)
    .filter((word) => word.length >= 4 && !KEYWORD_STOP_WORDS.has(word));
  const capabilityKeywords: string[] = [];
  if (TECH.test(text)) {
    capabilityKeywords.push(
      entityMode(p.entityType) === "forprofit" ? "SBIR" : "technology capacity",
      "artificial intelligence",
      "software",
    );
  } else if (entityMode(p.entityType) === "forprofit") {
    capabilityKeywords.push("small business grants");
  } else {
    capabilityKeywords.push("community grants");
  }
  return [
    ...new Set(
      [
        ind,
        purpose,
        ...demographicKeywords,
        ...capabilityKeywords,
        ...matchedIntentPhrases,
        ...domainKeywords,
        ...anchors.slice(0, 3),
      ]
        .map((keyword) => keyword.trim().toLowerCase())
        .filter(Boolean),
    ),
  ].slice(0, 5);
}

/** Tech profiles also search Science & Technology alongside their sector. */
export function scoutCategories(
  sector: string | null | undefined,
  industry: string | null | undefined,
): string {
  const safeSector = typeof sector === "string" ? sector : "";
  const safeIndustry = typeof industry === "string" ? industry : "";
  const set = new Set([safeSector, ...(TECH.test(safeIndustry) ? ["ST"] : [])].filter(Boolean));
  return [...set].join("|");
}

const INSTITUTION_ONLY =
  /\b(colleges?|universit(y|ies)|tribal|tribes?|hispanic[- ]serving|HBCUs?|invasive species)\b/i;
/** Blocks university/tribal-only programs that slip into for-profit feeds via "Others". */
export function isInstitutionOnlyTitle(
  title: string | null | undefined,
  mode: EntityMode,
): boolean {
  if (typeof title !== "string") return false;
  return mode === "forprofit" && INSTITUTION_ONLY.test(title);
}

export type HonestEligibilityProfile = {
  state?: string | null;
  city?: string | null;
  county?: string | null;
  entity_type?: string | null;
  lifecycle_stage?: string | null;
  months_in_business?: number | null;
  annual_revenue?: number | null;
  income_band?: string | null;
  funding_goal?: number | string | null;
  demographic_tags?: readonly string[] | null;
  sam_status?: string | null;
};

export type HonestEligibilityGrant = {
  status?: string | null;
  directory_only?: boolean | null;
  states?: readonly string[] | null;
  eligible_states?: readonly string[] | null;
  cities?: readonly string[] | null;
  counties?: readonly string[] | null;
  eligible_entity_types?: readonly string[] | null;
  min_months_in_business?: number | null;
  requires_low_income?: boolean | null;
  requires_strict_demographic?: boolean | null;
  demographic_tags?: readonly string[] | null;
  cost_sharing_required?: boolean | null;
  cost_share_percentage?: number | null;
  amount_min?: number | null;
  amount_max?: number | null;
  award_floor?: number | null;
  award_ceiling?: number | null;
  stage_tags?: readonly string[] | null;
  required_documents?: readonly string[] | null;
};

export type HonestEligibilityResult = {
  eligible: boolean;
  fitScore: number;
  disqualifierReasons: string[];
  fitBreakdown: {
    operatingStage: number;
    awardAndMatchBurden: number;
    demographicAndGeographicPriority: number;
    eligibilityMatch: number;
    vaultReadiness: number;
  };
  requiresSamWarning: boolean;
};

export type TenureRange = { minimum: number; maximum: number | null };

/**
 * Operating tenure as a range, from the saved months and the lifecycle stage. A
 * saved zero means "opening day" only for a pre-launch applicant; on an operating
 * stage it is an unanswered database default, so the stage supplies the estimate.
 * The range distinguishes "known to be too new" from "cannot confirm yet".
 */
export function monthsInBusinessRange(profile: {
  lifecycle_stage?: string | null;
  months_in_business?: number | null;
}): TenureRange | null {
  const stage = (profile.lifecycle_stage ?? "").toLowerCase();
  const preLaunch = /idea|pre.?launch|not operating|not registered/.test(stage);
  const explicit = profile.months_in_business;
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit >= 0) {
    if (explicit > 0 || preLaunch) return { minimum: explicit, maximum: explicit };
  }
  if (preLaunch) return { minimum: 0, maximum: 0 };
  if (/early|startup|under 1 year|0.to.12/.test(stage)) return { minimum: 0, maximum: 11 };
  if (/established|operating|growth|1\+ years|expansion/.test(stage))
    return { minimum: 12, maximum: null };
  return null;
}

export function evaluateHonestEligibility(
  grant: HonestEligibilityGrant,
  profile: HonestEligibilityProfile,
  uploadedDocumentKeys: readonly string[] = [],
): HonestEligibilityResult {
  const reasons: string[] = [];
  if (grant.status?.toLowerCase() === "closed") {
    reasons.push("This grant is currently closed.");
  }
  if (grant.directory_only === true) {
    reasons.push("Directory listing only — no direct grant application available.");
  }

  const states = grant.states?.length ? grant.states : (grant.eligible_states ?? []);
  const hasStateRestriction =
    states.length > 0 &&
    !states.some((state) => ["ALL", "US", "NATIONAL"].includes(state.toUpperCase()));
  const profileState = stateCodeFromLocation(profile.state);
  if (hasStateRestriction) {
    if (!profileState) {
      reasons.push(
        `Add your state to your profile to confirm eligibility for programs limited to ${states.join(", ")}.`,
      );
    } else if (
      !states.some(
        (state) =>
          stateCodeFromLocation(state) === profileState || state.toUpperCase() === profileState,
      )
    ) {
      reasons.push(
        `Restricted to businesses in: ${states.join(", ")}. Your profile is set to ${profile.state ?? "unspecified"}.`,
      );
    }
  }

  const grantCities = (grant.cities ?? []).filter(
    (city) => typeof city === "string" && city.trim(),
  );
  const grantCounties = (grant.counties ?? []).filter(
    (county) => typeof county === "string" && county.trim(),
  );
  const profileCity = normalizePlaceName(profile.city);
  const profileCounty = normalizePlaceName(profile.county);
  const cityOk = grantCities.length ? placeNameMatches(grantCities, profile.city) : null;
  const countyOk = grantCounties.length ? placeNameMatches(grantCounties, profile.county) : null;

  if (grantCities.length && grantCounties.length) {
    // City and county are alternative service areas, not cumulative gates.
    if (!profileCity && !profileCounty) {
      reasons.push(
        `Add your city or county to your profile to confirm eligibility for programs limited to ${[...grantCities, ...grantCounties].join(" or ")}.`,
      );
    } else if (profileCity && profileCounty && cityOk === false && countyOk === false) {
      // Only reject when both parts are known to be outside the service area;
      // an unknown county could still qualify the applicant.
      reasons.push(
        `Restricted to businesses in: ${[...grantCities, ...grantCounties].join(" or ")}. Your profile is set to ${[profile.city, profile.county].filter(Boolean).join(", ") || "unspecified"}.`,
      );
    }
  } else if (grantCities.length) {
    if (!profileCity) {
      reasons.push(
        `Add your city to your profile to confirm eligibility for programs limited to ${grantCities.join(", ")}.`,
      );
    } else if (!cityOk) {
      reasons.push(
        `Restricted to businesses in: ${grantCities.join(", ")}. Your profile city is ${profile.city ?? "unspecified"}.`,
      );
    }
  } else if (grantCounties.length && profileCounty && !countyOk) {
    reasons.push(
      `Restricted to businesses in: ${grantCounties.join(", ")}. Your profile county is ${profile.county ?? "unspecified"}.`,
    );
  }

  const entityTypes = grant.eligible_entity_types ?? [];
  const normalizedEntity = (profile.entity_type ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const entityMatches = (entityType: string) => {
    const required = entityType
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (required === normalizedEntity) return true;
    if (required.includes("sole") || required.includes("individual")) {
      return /sole|individual|pre formation/.test(normalizedEntity);
    }
    if (required.includes("for profit") || required.includes("small business")) {
      return !/nonprofit|non profit|government|tribal/.test(normalizedEntity);
    }
    if (required.includes("nonprofit"))
      return /nonprofit|non profit|501 c 3/.test(normalizedEntity);
    return false;
  };
  if (entityTypes.length > 0 && (!normalizedEntity || !entityTypes.some(entityMatches))) {
    reasons.push(`Requires entity type: ${entityTypes.join(", ")}.`);
  }

  const tenure = monthsInBusinessRange(profile);
  const monthsInBusiness = tenure?.minimum ?? 0;
  const minimumMonths = grant.min_months_in_business ?? 0;
  if (minimumMonths > 0) {
    if (!tenure) {
      reasons.push(
        `This grant requires at least ${minimumMonths} months in business; the profile does not specify operating history.`,
      );
    } else if (tenure.maximum !== null && minimumMonths > tenure.maximum) {
      reasons.push(
        `This grant requires at least ${minimumMonths} months in business; the profile stage indicates fewer than ${minimumMonths} months.`,
      );
    } else if (minimumMonths > tenure.minimum) {
      reasons.push(
        tenure.minimum > 0
          ? `This grant requires at least ${minimumMonths} months in business; the profile confirms at least ${tenure.minimum} months but does not confirm the full requirement.`
          : `This grant requires at least ${minimumMonths} months in business; the profile stage does not confirm that much operating history.`,
      );
    }
  }

  const profileTags = profile.demographic_tags ?? [];
  const grantTags = grant.demographic_tags ?? [];
  if (grant.requires_strict_demographic === true && grantTags.length > 0) {
    if (!demographicRequirementMatches(grantTags, profileTags)) {
      reasons.push(`Restricted to founders matching: ${grantTags.join(", ")}.`);
    }
  }

  if (reasons.length) {
    return {
      eligible: false,
      fitScore: 0,
      disqualifierReasons: reasons,
      fitBreakdown: {
        operatingStage: 0,
        awardAndMatchBurden: 0,
        demographicAndGeographicPriority: 0,
        eligibilityMatch: 0,
        vaultReadiness: 0,
      },
      requiresSamWarning: false,
    };
  }

  const stageTags = (grant.stage_tags ?? []).map((tag) =>
    tag.toLowerCase().replace(/[^a-z0-9+]+/g, "_"),
  );
  let operatingStage = 10;
  const exactStage =
    (stageTags.some((tag) => /0\+|all_stages|pre_launch|0_to_12_months/.test(tag)) &&
      monthsInBusiness < 12) ||
    (stageTags.some((tag) => /early_stage/.test(tag)) &&
      monthsInBusiness >= 12 &&
      monthsInBusiness < 36) ||
    (stageTags.some((tag) => /established/.test(tag)) && monthsInBusiness >= 12);
  if (exactStage || grant.min_months_in_business === 0) {
    operatingStage = 15;
  } else if (
    stageTags.some((tag) => /pre_launch|startup|early_stage|established|operating|growth/.test(tag))
  ) {
    operatingStage = 5;
  }

  const amountMin = grant.amount_min ?? grant.award_floor ?? null;
  const amountMax = grant.amount_max ?? grant.award_ceiling ?? null;
  const fundingGoal = Number(String(profile.funding_goal ?? "").replace(/[^0-9.]/g, ""));
  let awardSizeFit = 7;
  if (
    Number.isFinite(fundingGoal) &&
    fundingGoal > 0 &&
    (amountMin !== null || amountMax !== null)
  ) {
    const withinRange =
      (amountMin === null || amountMin <= fundingGoal) &&
      (amountMax === null || amountMax >= fundingGoal);
    if (withinRange) {
      awardSizeFit = 10;
    } else {
      const nearestBound = amountMin !== null && fundingGoal < amountMin ? amountMin : amountMax;
      const relativeGap =
        nearestBound === null || nearestBound === 0
          ? 1
          : Math.abs(fundingGoal - nearestBound) / fundingGoal;
      awardSizeFit = relativeGap <= 0.25 ? 8 : relativeGap <= 0.75 ? 6 : 3;
    }
  }
  let matchBurdenFit = 5;
  if (grant.cost_sharing_required) {
    const contributionPenalty =
      grant.cost_share_percentage == null
        ? 1
        : Math.min(3, Math.ceil(grant.cost_share_percentage / 20));
    const capacityPenalty = monthsInBusiness < 12 && (profile.annual_revenue ?? 0) < 50000 ? 2 : 0;
    matchBurdenFit = Math.max(0, 5 - contributionPenalty - capacityPenalty);
  }
  const awardAndMatchBurden = awardSizeFit + matchBurdenFit;

  const matchesPriority = demographicRequirementMatches(grantTags, profileTags);
  const demographicAndGeographicPriority = matchesPriority
    ? 10
    : grantTags.length > 0
      ? 0
      : hasStateRestriction
        ? 10
        : 5;

  const requiredDocuments = grant.required_documents ?? [];
  const ready = new Set(uploadedDocumentKeys);
  const matched = requiredDocuments.filter((document) => ready.has(document)).length;
  const vaultReadiness =
    requiredDocuments.length === 0 ? 10 : Math.round((matched / requiredDocuments.length) * 10);

  // A program reserved for low/moderate-income founders is a stronger match for an
  // applicant who has confirmed that band than the generic demographic score shows.
  const eligibilityMatch =
    grant.requires_low_income === true && profile.income_band === "lmi" ? 5 : 0;

  const requiresSamWarning =
    requiredDocuments.includes("sam_gov_registration") ||
    requiredDocuments.includes("uei_number") ||
    requiredDocuments.includes("uei");

  return {
    eligible: true,
    fitScore:
      operatingStage +
      awardAndMatchBurden +
      demographicAndGeographicPriority +
      eligibilityMatch +
      vaultReadiness,
    disqualifierReasons: [],
    fitBreakdown: {
      operatingStage,
      awardAndMatchBurden,
      demographicAndGeographicPriority,
      eligibilityMatch,
      vaultReadiness,
    },
    requiresSamWarning: requiresSamWarning && profile.sam_status !== "active",
  };
}
