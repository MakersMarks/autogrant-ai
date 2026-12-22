import {
  normalizePreviewCriteria,
  type FundingForm,
  type PreviewCriterion,
  type PreviewProgram,
  type PreviewRegion,
} from "@/lib/grants/preview-ranking";
import { parseLocation, placeNameMatches } from "@/lib/grants-gov/rules";
import {
  deadlineInstantPassed,
  deadlineLocalDate,
  formatDeadlineDate,
  type DeadlineDetail,
} from "@/lib/grants/deadline-detail";
import {
  compactLimits,
  evaluateHardLimits,
  hardLimitLabels,
  type HardEligibilityLimits,
} from "@/lib/grants/hard-limits";

/**
 * Whether a real program fits a real business.
 *
 * Two tests must both pass before a card is offered as a match: the program's
 * applicant types include a for-profit small business, and the program's trade
 * is not one this business cannot use. A program that passes those but is
 * fenced to another state, or reserved for an owner type the visitor did not
 * pick, is not shown as a match either.
 */
export type PreviewBusiness = {
  key: string;
  label: string;
  /** Words that describe this trade in a funder's text. */
  words: string[];
  /** Topics this business cannot use; a program about them is not a match. */
  excluded: RegExp | null;
};

export const PREVIEW_BUSINESSES: PreviewBusiness[] = [
  {
    key: "salon",
    label: "Salon, barber or spa",
    words: ["salon", "beauty", "barber", "cosmetolog", "stylist", "spa", "personal care"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bmanufactur|\bagricultur|\bfarm(?:er|ing)?\b|\bfood\b|\bexport\b|\bconstruction\b|\bchild ?care\b|\bdaycare\b|\bpreschool\b|\bhealth ?care\b|\bmedical\b|\bmining\b|\benergy\b|\btransit\b/iu,
  },
  {
    key: "bakery",
    label: "Bakery or cafe",
    words: ["bakery", "baker", "cafe", "coffee", "pastry", "restaurant", "food"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bEtsy\b|\bmanufactur|\bchild ?care\b|\bdaycare\b|\bconstruction\b|\bmining\b|\bexport\b/iu,
  },
  {
    key: "restaurant",
    label: "Restaurant or food truck",
    words: ["restaurant", "food truck", "catering", "kitchen", "food", "hospitality"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bEtsy\b|\bmanufactur|\bchild ?care\b|\bdaycare\b|\bconstruction\b|\bmining\b|\bexport\b/iu,
  },
  {
    key: "auto",
    label: "Auto repair or detailing",
    words: [
      "auto",
      "automotive",
      "repair shop",
      "car repair",
      "mechanic",
      "garage",
      "diesel",
      "car wash",
      "detailing",
      "tire",
    ],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bmanufactur|\bagricultur|\bfarm(?:er|ing)?\b|\bexport\b|\bchild ?care\b|\bdaycare\b|\bpreschool\b|\b(?:long covid|healthy child(?:ren|hood)?|child development|early childhood)\b|\b(?:salons?|barber(?:shop)?s?|beauty|cosmetolog\w*|esthetician\w*|hair stylist\w*|nail (?:tech\w*|salons?)|spa)\b|\b(?:restaurants?|food (?:business(?:es)?|services?|trucks?|systems?|processing|and beverage)|catering|bakery|bakeries|grocery|supermarket)\b/iu,
  },
  {
    key: "childcare",
    label: "Daycare or preschool",
    words: ["child care", "childcare", "daycare", "preschool", "early childhood", "education"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bmanufactur|\bconstruction\b|\bmining\b|\bexport\b/iu,
  },
  {
    key: "landscaping",
    label: "Landscaping or lawn care",
    words: ["landscap", "lawn", "garden", "nursery", "tree service", "outdoor"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bchild ?care\b|\bdaycare\b|\bmining\b|\bexport\b/iu,
  },
  {
    key: "retail",
    label: "Retail shop",
    words: ["retail", "storefront", "shop", "boutique", "merchant"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bmanufactur|\bfarm(?:er|ing)?\b|\bchild ?care\b|\bdaycare\b|\bmining\b|\bexport\b/iu,
  },
  {
    key: "construction",
    label: "Construction or trades",
    words: ["construction", "contractor", "trades", "plumbing", "electrical", "hvac"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bchild ?care\b|\bdaycare\b|\bexport\b/iu,
  },
  {
    key: "cleaning",
    label: "Cleaning or janitorial",
    words: ["cleaning", "janitor", "maid", "housekeeping", "pressure wash", "window cleaning"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\btechnology\b|\bsoftware\b|\blife sciences\b|\bagricultur|\bfarm(?:er|ing)?\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "professional",
    label: "Consulting or professional services",
    words: [
      "consulting",
      "consultant",
      "accounting",
      "bookkeeping",
      "law firm",
      "marketing",
      "advertising",
      "design",
      "architect",
      "engineer",
    ],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b/iu,
  },
  {
    key: "healthcare",
    label: "Clinic, dental or health practice",
    words: [
      "clinic",
      "dental",
      "dentist",
      "medical",
      "biomed",
      "health",
      "therapy",
      "therapist",
      "pharmacy",
      "chiropract",
    ],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b|\bconstruction\b/iu,
  },
  {
    key: "fitness",
    label: "Gym, studio or fitness",
    words: [
      "gym",
      "fitness",
      "yoga",
      "pilates",
      "personal training",
      "martial arts",
      "dance studio",
    ],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "ecommerce",
    label: "Online shop or e-commerce",
    words: [
      "ecommerce",
      "e-commerce",
      "online store",
      "etsy",
      "shopify",
      "dropship",
      "marketplace",
    ],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "creative",
    label: "Artist, photographer or creative",
    words: [
      "artist",
      "photograph",
      "creative",
      "designer",
      "illustrator",
      "musician",
      "maker",
      "craft",
      "videograph",
    ],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "tech",
    label: "Software or tech company",
    words: ["software", "saas", "app", "technology", "developer", "it services", "data", "cyber"],
    excluded: /\bmarine\b|\bfisher|\bagricultur|\bfarm(?:er|ing)?\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "transportation",
    label: "Trucking, delivery or transport",
    words: [
      "trucking",
      "truck",
      "delivery",
      "courier",
      "freight",
      "logistics",
      "transportation",
      "rideshare",
      "taxi",
    ],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "manufacturing",
    label: "Manufacturer or maker",
    words: ["manufactur", "factory", "production", "assembly", "fabrication"],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "farm",
    label: "Farm, ranch or agriculture",
    words: [
      "farm",
      "farmer",
      "ranch",
      "agricultur",
      "livestock",
      "crop",
      "dairy",
      "greenhouse",
      "vineyard",
      "orchard",
    ],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "realestate",
    label: "Real estate or property",
    words: ["real estate", "property management", "landlord", "rental", "realtor", "apartment"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b|\bagricultur|\bfarm(?:er|ing)?\b/iu,
  },
  {
    key: "pets",
    label: "Pet care or grooming",
    words: ["pet", "dog", "cat", "grooming", "kennel", "veterinary", "vet clinic", "animal"],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b/iu,
  },
  {
    key: "events",
    label: "Event planning or catering",
    words: ["event", "wedding", "planner", "catering", "venue", "party", "florist"],
    excluded:
      /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b|\bchild ?care\b|\bdaycare\b|\bconstruction\b/iu,
  },
  {
    key: "any",
    label: "Another small business",
    words: ["small business", "business"],
    excluded: /\bmarine\b|\bfisher|\bsbir\b|\bsttr\b/iu,
  },
];

/** The pick that lets a visitor type a trade the list does not name. */
export const OTHER_BUSINESS_KEY = "other";
export const OTHER_BUSINESS_LABEL = "Other — type your business";

/**
 * The business rules for a pick, or for the visitor's own words.
 *
 * A typed trade is matched to the closest named trade, so its real exclusion
 * rules still apply. A trade no word matches keeps the plain small-business
 * rule instead of claiming every program fits.
 */
export function businessFromInput(key: string, description = ""): PreviewBusiness {
  const text = description.trim().slice(0, 80);
  if (key !== OTHER_BUSINESS_KEY) return businessFor(key);
  if (!text) return businessFor("any");
  const detected = businessForIndustry(text);
  if (detected.key !== "any") return { ...detected, key: OTHER_BUSINESS_KEY, label: text };
  const fallback = businessFor("any");
  return {
    key: OTHER_BUSINESS_KEY,
    label: text,
    words: text.toLowerCase().split(/\s+/u).filter(Boolean).slice(0, 8),
    excluded: fallback.excluded,
  };
}

export function businessFor(key: string): PreviewBusiness {
  const found = PREVIEW_BUSINESSES.find((type) => type.key === key.trim().toLowerCase());
  if (found) return found;
  // An unknown pick is the plain small-business rule, never another trade's
  // rules or another trade's pack.
  return PREVIEW_BUSINESSES.find((type) => type.key === "any")!;
}

/**
 * The picks in the order a person reads them: named trades A to Z, then the
 * general pick. The stored order above is the history of the list, not the
 * order a visitor should have to scan.
 */
export function sortedBusinessOptions(): PreviewBusiness[] {
  return [...PREVIEW_BUSINESSES].sort((a, b) => {
    if (a.key === "any") return 1;
    if (b.key === "any") return -1;
    return a.label.localeCompare(b.label, "en");
  });
}

/** The trade a profile's own industry words describe, for the same two tests. */
export function businessForIndustry(industry: string): PreviewBusiness {
  const text = industry.trim().toLowerCase();
  if (!text) return businessFor("any");
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patternFor = (word: string) => {
    const escaped = escape(word);
    // Short words need a full word match so "spa" does not match "aerospace".
    return word.length <= 3
      ? new RegExp(`\\b${escaped}(?:s|es)?\\b`, "iu")
      : new RegExp(`\\b${escaped}`, "iu");
  };
  let best = businessFor("any");
  let bestScore = 0;
  let bestIndex = Number.POSITIVE_INFINITY;
  for (const type of PREVIEW_BUSINESSES) {
    if (type.key === "any") continue;
    let score = 0;
    let firstIndex = Number.POSITIVE_INFINITY;
    for (const word of type.words) {
      const match = patternFor(word).exec(text);
      if (!match) continue;
      score += 1;
      firstIndex = Math.min(firstIndex, match.index);
    }
    if (score > bestScore || (score === bestScore && score > 0 && firstIndex < bestIndex)) {
      best = type;
      bestScore = score;
      bestIndex = firstIndex;
    }
  }
  return best;
}

/** Text the trade test reads: title, summary, funder, keywords. */
function tradeText(row: PreviewProgram): string {
  return `${row.title} ${row.summary_text ?? ""} ${row.funder_name ?? ""} ${row.funder ?? ""} ${(
    row.keywords ?? []
  ).join(" ")}`;
}

/** Test one: the funder's applicant list includes a for-profit business. */
export function applicantAllowsForProfit(row: PreviewProgram): boolean {
  const types = row.eligible_entity_types ?? [];
  if (types.length) {
    return types.some((type) => /for.?profit|small business|commercial|business/i.test(type));
  }
  // Older records carry only the plain line, so read that.
  return /for.?profit|small business|business/i.test(row.eligibility_line ?? "");
}

/** Test two: this business's trade is not excluded by the program's topic. */
export function tradeFits(row: PreviewProgram, business: PreviewBusiness): boolean {
  return tradeFitsText(tradeText(row), business);
}

/** The same trade test against any program's own title, summary and rules. */
export function tradeFitsText(text: string, business: PreviewBusiness): boolean {
  if (!business.excluded) return true;
  return !business.excluded.test(text);
}

const OWNER_LABELS: Record<string, string> = {
  women_owned: "Women-owned businesses only",
  woman_owned: "Women-owned businesses only",
  women: "Women-owned businesses only",
  veteran_owned: "Veteran-owned businesses only",
  veteran: "Veteran-owned businesses only",
  minority_owned: "Minority-owned businesses only",
  minority: "Minority-owned businesses only",
  african_diaspora: "Black-owned businesses only",
  black_owned: "Black-owned businesses only",
  hispanic_owned: "Hispanic or Latino founders only",
  asian_owned: "Asian American founders only",
  pacific_islander_owned: "Pacific Islander founders only",
  indigenous_owned: "Native American or Indigenous founders only",
  mena_owned: "Middle Eastern or North African founders only",
  lgbtq: "LGBTQ+-owned businesses only",
  lgbtq_owned: "LGBTQ+-owned businesses only",
  rural: "Rural businesses only",
  rural_business: "Rural businesses only",
  immigrant_owned: "Immigrant or refugee founders only",
  refugee_owned: "Immigrant or refugee founders only",
  military_spouse_owned: "Military spouses only",
  disability_owned: "Founders with a disability only",
  hubzone_or_low_income: "Low-income or HUBZone founders only",
  justice_impacted: "Justice-impacted founders only",
  student: "Students only",
  student_founder: "Students only",
  youth: "Young founders only",
};

/** One plain sentence for a set-aside, or null when there is none. */
export function restrictionLine(row: PreviewProgram): string | null {
  const labels = [
    ...new Set(
      (row.set_asides ?? [])
        .map((value) => OWNER_LABELS[value.toLowerCase()] ?? null)
        .filter(Boolean),
    ),
  ] as string[];
  if (!labels.length) return null;
  if (labels.length === 1) return `${labels[0]}.`;
  const tags = new Set((row.set_asides ?? []).map((tag) => tag.toLowerCase()));
  if (row.demographic_match === "all" && tags.has("african_diaspora") && tags.has("women_owned")) {
    return "Black women only.";
  }
  const joiner = row.demographic_match === "all" ? " and " : " or ";
  return `${labels.map((label) => label.replace(/ only$/u, "")).join(joiner)}.`;
}

export type OwnerType =
  | "any"
  | "woman"
  | "veteran"
  | "minority"
  | "black"
  | "lgbtq"
  | "rural"
  | "immigrant"
  | "indigenous"
  | "hispanic"
  | "asian"
  | "pacific_islander"
  | "mena"
  | "military_spouse"
  | "disability"
  | "low_income"
  | "justice_impacted"
  | "student";

/** One owner type from the picker, or every set-aside the founder fits. */
export type OwnerFilter = OwnerType | readonly OwnerType[];

export function ownerFits(row: PreviewProgram, owner: OwnerFilter): boolean {
  const restriction = restrictionLine(row);
  if (!restriction) return true;
  const owners = (Array.isArray(owner) ? owner : [owner as OwnerType]).filter(
    (value): value is Exclude<OwnerType, "any"> => value !== "any",
  );
  // A restricted prize is not a match for someone who has not said they fit it.
  if (!owners.length) return false;
  // A program that names every set-aside needs every one of them. Dream Forward
  // pays Black women, so a Black man or a non-Black woman is not a match.
  if (row.demographic_match === "all") {
    const tags = (row.set_asides ?? []).map((tag) => tag.toLowerCase());
    if (!tags.length) return true;
    return tags.every((tag) => {
      const types = SET_ASIDE_OWNER_TYPES[tag];
      if (types?.length) return types.some((type) => owners.includes(type));
      return owners.some((value) => OWNER_TESTS[value].test(restriction));
    });
  }
  // A founder can fit more than one set-aside; one program is enough to match.
  return owners.some((value) => OWNER_TESTS[value].test(restriction));
}

/**
 * How each owner type is named in a program's set-aside line. A Black founder
 * is tagged black_owned, while a program may say african_diaspora, so the two
 * spellings meet here instead of leaving the program unmatched.
 */
const SET_ASIDE_OWNER_TYPES: Record<string, readonly Exclude<OwnerType, "any">[]> = {
  women_owned: ["woman"],
  woman_owned: ["woman"],
  women: ["woman"],
  veteran_owned: ["veteran"],
  veteran: ["veteran"],
  minority_owned: ["minority"],
  minority: ["minority"],
  african_diaspora: ["black"],
  black_owned: ["black"],
  hispanic_owned: ["hispanic"],
  asian_owned: ["asian"],
  pacific_islander_owned: ["pacific_islander"],
  indigenous_owned: ["indigenous"],
  mena_owned: ["mena"],
  lgbtq: ["lgbtq"],
  lgbtq_owned: ["lgbtq"],
  rural: ["rural"],
  rural_business: ["rural"],
  immigrant_owned: ["immigrant"],
  refugee_owned: ["immigrant"],
  military_spouse_owned: ["military_spouse"],
  disability_owned: ["disability"],
  hubzone_or_low_income: ["low_income"],
  justice_impacted: ["justice_impacted"],
  student: ["student"],
  student_founder: ["student"],
  youth: ["student"],
};

const OWNER_TESTS: Record<Exclude<OwnerType, "any">, RegExp> = {
  woman: /women-owned/iu,
  veteran: /veteran-owned/iu,
  minority: /minority-owned/iu,
  black: /black-owned/iu,
  lgbtq: /lgbtq/iu,
  rural: /rural/iu,
  immigrant: /immigrant|refugee/iu,
  indigenous: /native american|indigenous/iu,
  hispanic: /hispanic|latino/iu,
  asian: /asian american/iu,
  pacific_islander: /pacific islander/iu,
  mena: /middle eastern|north african/iu,
  military_spouse: /military spouse/iu,
  disability: /disability/iu,
  low_income: /low-income|hubzone/iu,
  justice_impacted: /justice-impacted/iu,
  student: /students only/iu,
};

/** Turn a directory scope object into a region. A missing scope is not national. */
export function regionFromScope(
  level: string | undefined,
  states: readonly string[] | undefined,
): PreviewRegion {
  const codes = (states ?? []).filter((code) => code && code.toUpperCase() !== "ALL");
  if (!level) return { scope: "unstated", states: [] };
  if (level === "national") return { scope: "nationwide", states: [] };
  if (codes.length > 1) return { scope: "states", states: codes };
  if (codes.length === 1) return { scope: "state", states: codes };
  // A local program with no state still declares its city/county fence, and
  // placeFits enforces that fence. It is not an unstated geography.
  if (level === "local_county") return { scope: "nationwide", states: [] };
  return { scope: "unstated", states: [] };
}

/** Set-asides a funder names in its own eligibility text. */
export function setAsidesFromText(text: string): string[] {
  const found = new Set<string>();
  if (/\bwomen[- ]owned\b|\bwoman[- ]owned\b|\bwomen entrepreneurs?\b/iu.test(text))
    found.add("women_owned");
  if (/\bveteran[- ]owned\b|\bservice-disabled veteran/iu.test(text)) found.add("veteran_owned");
  if (/\bminority[- ]owned\b|\bsocially and economically disadvantaged\b/iu.test(text))
    found.add("minority_owned");
  return [...found];
}

export function regionFor(row: PreviewProgram): PreviewRegion {
  if (row.region) return row.region;
  const scoped = (row.states ?? []).filter((code) => code && code.toUpperCase() !== "ALL");
  if (scoped.length > 1) return { scope: "states", states: scoped };
  if (scoped.length === 1) return { scope: "state", states: scoped };
  return { scope: row.scope_stated === false ? "unstated" : "nationwide", states: [] };
}

const STATE_NAMES: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

/**
 * Where the work must happen, taken from the program's own words. A single named
 * state is a state program; a sentence that names many states is multi-state;
 * explicit nationwide wording is nationwide. Anything else is "unstated", which
 * is never presented as national.
 */
export function regionFromText(text: string): PreviewRegion {
  if (
    /\bnationwide\b|\bnation-wide\b|\ball (?:50 )?states\b|\banywhere in the (?:us|u\.s\.|united states)\b/iu.test(
      text,
    )
  ) {
    return { scope: "nationwide", states: [] };
  }
  const found = new Set<string>();
  for (const [name, code] of Object.entries(STATE_NAMES)) {
    if (new RegExp(`\\b${name.replace(" ", "\\s+")}\\b`, "iu").test(text)) found.add(code);
  }
  if (found.size === 1) return { scope: "state", states: [...found] };
  if (found.size > 1) return { scope: "states", states: [...found] };
  return { scope: "unstated", states: [] };
}

const placeTitle = (value: string) =>
  value.trim().replace(/\b\w/gu, (letter) => letter.toUpperCase());

export function regionLabel(row: PreviewProgram): string {
  // A town or county fence is the useful fact on the card: "Davenport only"
  // tells a founder in another town that the program is not for them. Check it
  // before the region label so a city/county row with no state is not called
  // "Nationwide".
  const cities = (row.cities ?? []).filter(Boolean);
  const counties = (row.counties ?? []).filter(Boolean);
  if (cities.length && !counties.length) return `${cities.map(placeTitle).join(", ")} only`;
  if (counties.length && !cities.length) return `${counties.map(placeTitle).join(", ")} only`;
  if (cities.length && counties.length) {
    return `${cities.map(placeTitle).join(", ")} or ${counties.map(placeTitle).join(", ")} only`;
  }
  const region = regionFor(row);
  if (region.scope === "nationwide") return "Nationwide";
  if (region.scope === "unstated") return "Scope not stated";
  return `${region.states.join(", ")} only`;
}

export function regionFits(row: PreviewProgram, state: string): boolean {
  const chosen = state.trim().toUpperCase();
  if (!chosen || chosen === "ALL") return true;
  const region = regionFor(row);
  if (region.scope === "nationwide") return true;
  if (region.scope === "unstated") return false;
  return region.states.includes(chosen);
}

/** The date rule: dates are read as calendar dates, in the reader's own zone. */
export function localToday(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function localDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(iso);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
}

/** "Checked Dec 9, 2026" — always read as the reader's own date. */
export function checkedLabel(iso: string | null | undefined): string {
  if (!iso) return "Checked date not stated";
  const date = localDate(iso);
  if (!date) return "Checked date not stated";
  return `Checked ${date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
}

export function daysLeft(iso: string | null | undefined, today = localToday()): number | null {
  const date = iso ? localDate(iso) : null;
  const now = localDate(today);
  if (!date || !now) return null;
  return Math.round((date.getTime() - now.getTime()) / 86_400_000);
}

/** "Closes May 1, 2028", with a day count only inside ninety days. */
export function closeLabel(
  iso: string | null | undefined,
  today = localToday(),
  rolling = false,
  detail?: DeadlineDetail | null,
  now: Date = new Date(),
): string {
  if (!iso) {
    if (detail?.nextExpectedDate) {
      return `Next expected ${formatDeadlineDate(detail.nextExpectedDate)} (recurring; not confirmed)`;
    }
    return rolling ? "Rolling applications — check the next cycle" : "Deadline not stated";
  }
  const date = localDate(iso);
  if (!date) return "Deadline not stated";
  const effectiveToday = deadlineLocalDate(detail, now) ?? today;
  const left = daysLeft(iso, effectiveToday);
  const written = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const timeLabel = detail?.time
    ? ` at ${detail.time}${detail.timeZone ? ` ${detail.timeZone}` : " (time zone not stated)"}`
    : "";
  if (left === null) return `Closes ${written}${timeLabel}`;
  if (left < 0) return "Closed — check the next cycle";
  if (left === 0) {
    if (deadlineInstantPassed(iso, detail, now)) {
      return `Closed — deadline passed${timeLabel}`;
    }
    return `Closes today${timeLabel}, ${written}`;
  }
  if (left <= 90) {
    return `Closes ${written}${timeLabel} (${left} day${left === 1 ? "" : "s"} left)`;
  }
  return `Closes ${written}${timeLabel}`;
}

/**
 * The largest published maximum award, and how many rows publish one. Awards
 * are never added together: six separate grants are not one pot of money.
 */
export function publishedAwardMaximum(rows: readonly Pick<PreviewProgram, "amount_max">[]): {
  count: number;
  largest: number | null;
} {
  let count = 0;
  let largest: number | null = null;
  for (const row of rows) {
    const value = row.amount_max;
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) continue;
    count += 1;
    largest = largest === null ? value : Math.max(largest, value);
  }
  return { count, largest };
}

/** Cash only when the record says cash; reimbursement only when it says so. */
export function fundingFormFor(row: PreviewProgram): FundingForm {
  if (row.funding_form && row.funding_form !== "unstated") return row.funding_form;
  const text = `${row.title} ${row.summary_text ?? ""} ${(row.documents ?? []).join(" ")}`;
  if (/\breimburs/iu.test(text)) return "reimbursement";
  if (/\bupfront\b|\bpaid in advance\b|\badvance payment\b/iu.test(text)) return "cash";
  return "unstated";
}

export function fundingFormLabel(row: PreviewProgram): string {
  const form = fundingFormFor(row);
  if (form === "reimbursement") return "Reimbursement after you spend";
  if (form === "cash") return "Cash, paid to you";
  return "Cash or reimbursement: not stated";
}

export function matchLabel(row: PreviewProgram): string {
  if (row.match_required === true) return "Match required — you must put in money too";
  if (row.match_required === false) return "No match required";
  return "Match: not stated";
}

export function eligibilityLine(row: PreviewProgram): string {
  const raw = (row.eligibility_line ?? "").trim();
  if (!raw || /others?\s*\(see text field/i.test(raw)) {
    return "Eligibility unclear — read the funder page";
  }
  const sentence = raw.split(/(?<=\.)\s/u)[0] ?? raw;
  return sentence.length > 180 ? `${sentence.slice(0, 177)}…` : sentence;
}

export function documentsFor(row: PreviewProgram): string[] {
  return [...new Set((row.documents ?? []).map((item) => item.trim()).filter(Boolean))];
}

/** Published scoring criteria for a public card, already cleaned and capped. */
export function criteriaFor(row: PreviewProgram): PreviewCriterion[] {
  return normalizePreviewCriteria(row.rubric_criteria);
}

/** "Business need (30%)", or just the criterion when no weight is published. */
export function criterionLabel(item: PreviewCriterion): string {
  if (item.weightPercent === undefined) return item.criterion;
  const weight = Number.isInteger(item.weightPercent)
    ? String(item.weightPercent)
    : String(Math.round(item.weightPercent * 10) / 10);
  return `${item.criterion} (${weight}%)`;
}

/** One line of scoring criteria for a public card, or the honest fallback. */
export function scoringCriteriaSummary(row: PreviewProgram, maxShown = 8): string {
  const criteria = criteriaFor(row);
  if (!criteria.length) return "Not listed — check the funder page";
  const shown = criteria.slice(0, maxShown).map(criterionLabel).join(" · ");
  return criteria.length > maxShown ? `${shown} +${criteria.length - maxShown} more` : shown;
}

/** One line about the EIN rule, with silence kept as "not stated". */
export function einStatusLabel(status: PreviewProgram["ein_status"]): string {
  if (status === "required") return "Required";
  if (status === "not_required") return "Not needed";
  return "Not stated";
}

export type MatchSection = "match" | "hard" | "no";

/** The legal setup a guest can name. This is finer than the five applicant
 * types stored on a grant, so the entity rule below maps between them. */
export type LegalEntity =
  "not_registered" | "sole_proprietor" | "llc" | "corporation" | "partnership" | "nonprofit";

export const LEGAL_ENTITY_LABELS: Record<LegalEntity, string> = {
  not_registered: "not registered yet",
  sole_proprietor: "a sole proprietor or DBA",
  llc: "an LLC",
  corporation: "a corporation",
  partnership: "a partnership",
  nonprofit: "a nonprofit",
};

export const LEGAL_ENTITY_TAGS: Record<LegalEntity, string> = {
  not_registered: "entity_not_registered",
  sole_proprietor: "entity_sole_proprietor",
  llc: "entity_llc",
  corporation: "entity_corporation",
  partnership: "entity_partnership",
  nonprofit: "entity_nonprofit",
};

/** The saved profile value for a guest's legal setup. */
export function legalEntityProfileValue(entity: LegalEntity): string {
  if (entity === "not_registered") return "Not registered yet";
  if (entity === "sole_proprietor") return "Sole Proprietor / Creator";
  if (entity === "nonprofit") return "501(c)(3) Nonprofit";
  if (entity === "partnership") return "Partnership";
  return "LLC / Corp registered";
}

/** The legal setup a guest already answered, from the saved tags. */
export function legalEntityFromTags(tags: readonly string[]): LegalEntity | null {
  for (const entity of Object.keys(LEGAL_ENTITY_TAGS) as LegalEntity[]) {
    if (tags.includes(LEGAL_ENTITY_TAGS[entity])) return entity;
  }
  // A sitting saved before the legal-setup question used this tag.
  if (tags.includes("nonprofit_501c3")) return "nonprofit";
  return null;
}

export type EntityRuleResult = {
  status: "yes" | "fix" | "no";
  reason?: string;
  missing?: string;
};

const FOR_PROFIT_ENTITIES: readonly LegalEntity[] = [
  "sole_proprietor",
  "llc",
  "corporation",
  "partnership",
];

/**
 * Read one published applicant type from the program record. The record owns
 * the rule; this only translates the words a grant uses into a legal shape.
 */
function allowedEntityAccepts(value: string, entity: LegalEntity): "yes" | "fix" | "no" {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
  if (!normalized) return "no";
  if (/nonprofit|non profit|501|charit|church|faith/iu.test(normalized)) {
    return entity === "nonprofit" ? "yes" : "no";
  }
  if (/individual|sole propriet|sole prop|\bdba\b/iu.test(normalized)) {
    return entity === "not_registered" || entity === "sole_proprietor" ? "yes" : "no";
  }
  if (/not registered|unregistered|pre formation/iu.test(normalized)) {
    return entity === "not_registered" ? "yes" : "no";
  }
  if (/\bllc\b|limited liability/iu.test(normalized)) {
    return entity === "llc" ? "yes" : "no";
  }
  if (/corporation|\bcorp\b|\bs corp\b|\bc corp\b/iu.test(normalized)) {
    return entity === "corporation" ? "yes" : "no";
  }
  if (/partnership/iu.test(normalized)) {
    return entity === "partnership" ? "yes" : "no";
  }
  if (/for profit|small business|commercial|business/iu.test(normalized)) {
    if (FOR_PROFIT_ENTITIES.includes(entity)) return "yes";
    // A business that is not registered yet can fix this by registering.
    if (entity === "not_registered") return "fix";
    return "no";
  }
  return "no";
}

/**
 * Check the guest's legal setup against the program's own applicant list. A
 * missing answer is never a false no. A record that requires an LLC or a
 * corporation excludes a guest who is not registered yet.
 */
export function entityFit(
  row: Pick<PreviewProgram, "eligible_entity_types">,
  entity: LegalEntity | null | undefined,
): EntityRuleResult {
  const types = (row.eligible_entity_types ?? []).map((value) => value.trim()).filter(Boolean);
  if (!types.length) return { status: "yes" };
  if (!entity) {
    return {
      status: "fix",
      missing: "legal setup",
      reason: "Choose your legal setup to check this program's applicant rule.",
    };
  }
  let fixable = false;
  for (const value of types) {
    const result = allowedEntityAccepts(value, entity);
    if (result === "yes") return { status: "yes" };
    if (result === "fix") fixable = true;
  }
  if (fixable) {
    return {
      status: "fix",
      missing: "business registration",
      reason: "Register the business (for example, a DBA, LLC, or corporation) before applying.",
    };
  }
  return {
    status: "no",
    reason: `The Funder accepts ${types.join(", ")}. Your business is ${LEGAL_ENTITY_LABELS[entity]}.`,
  };
}

export type PreviewFilters = {
  business: PreviewBusiness;
  state: string;
  /**
   * The visitor's town or full address, when we know it. A programme fenced to
   * another town is not a match; an unknown town never hides a programme.
   */
  location?: string;
  /**
   * Whole months the business has traded, when the visitor told us. A program
   * that asks for more months is not a match; an unknown age keeps it.
   */
  monthsInBusiness?: number | null;
  owner: OwnerFilter;
  matchRequired: "any" | "required" | "none";
  closesThisMonth: boolean;
  fundingForm: "any" | "cash" | "reimbursement";
  sort: "closing" | "amount";
  today?: string;
  /** The guest's legal setup. Undefined keeps the older preview behavior;
   * null means the guest has not answered yet, so the rule is unknown. */
  entityType?: LegalEntity | null;
  /** Hard eligibility facts from the quiz or saved profile. Unknown keeps a row. */
  annualRevenue?: number | null;
  employeeCount?: number | null;
  ownerAge?: number | null;
  ownerAgeBand?: string | null;
  hasRequiredLicenses?: boolean | null;
  /** The founder's own industry words, for a program's named industries. */
  industryText?: string;
};

/** The structured hard limits a preview card carries. */
export function hardLimitsForPreview(row: PreviewProgram): HardEligibilityLimits {
  return compactLimits({
    ...(typeof row.minAge === "number" ? { minAge: row.minAge } : {}),
    ...(typeof row.maxAge === "number" ? { maxAge: row.maxAge } : {}),
    ...(typeof row.maxAnnualRevenue === "number" ? { maxAnnualRevenue: row.maxAnnualRevenue } : {}),
    ...(typeof row.minEmployees === "number" ? { minEmployees: row.minEmployees } : {}),
    ...(typeof row.maxEmployees === "number" ? { maxEmployees: row.maxEmployees } : {}),
    ...(typeof row.minMonthsInBusiness === "number" && row.minMonthsInBusiness > 0
      ? { minMonthsInBusiness: row.minMonthsInBusiness }
      : {}),
    ...(typeof row.maxYearsInBusiness === "number"
      ? { maxYearsInBusiness: row.maxYearsInBusiness }
      : {}),
    ...(row.eligible_industries?.length
      ? { eligibleIndustries: [...row.eligible_industries] }
      : {}),
    ...(row.excluded_industries?.length
      ? { excludedIndustries: [...row.excluded_industries] }
      : {}),
    ...(row.required_licenses?.length ? { requiredLicenses: [...row.required_licenses] } : {}),
    ...(row.stage_tags?.length ? { stageTags: [...row.stage_tags] } : {}),
  });
}

/** Plain lines shown on the card for the limits the funder stated. */
export function previewHardLimitLabels(row: PreviewProgram): string[] {
  return hardLimitLabels(hardLimitsForPreview(row));
}

type HardLimitVerdict = {
  status: "ok" | "no" | "fix";
  reason?: string;
  missing?: string;
};

/** Facts the quiz asks that map directly to the structured hard limits. */
export function previewHardFacts(
  answers: Readonly<Record<string, unknown>>,
): Partial<PreviewFilters> {
  const number = (key: string): number | null => {
    const value = answers[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value.replace(/[^0-9.]/gu, ""));
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    }
    return null;
  };
  const text = (key: string): string =>
    typeof answers[key] === "string" ? String(answers[key]).trim() : "";
  const revenue = number("b_revenue");
  const employees = number("b_employees");
  const months = number("b_months");
  const ageBand = text("i_age_band");
  const permits = answers["e_permits"];
  const industryText = [text("b_industry"), text("b_sector")].filter(Boolean).join(" ");
  return {
    ...(revenue !== null ? { annualRevenue: revenue } : {}),
    ...(employees !== null ? { employeeCount: employees } : {}),
    ...(months !== null ? { monthsInBusiness: months } : {}),
    ...(ageBand ? { ownerAgeBand: ageBand } : {}),
    ...(typeof permits === "boolean" ? { hasRequiredLicenses: permits } : {}),
    ...(industryText ? { industryText } : {}),
  };
}

/**
 * The funder's structured limits against what the visitor told us. A missing
 * fact never hides a row in the plain filter; the guest readiness flow asks for
 * it. A fact that contradicts a stated limit is a real no.
 */
function hardLimitVerdict(
  row: PreviewProgram,
  filters: PreviewFilters,
  askForMissing: boolean,
): HardLimitVerdict {
  const limits = hardLimitsForPreview(row);
  const businessText = `${filters.business.label} ${filters.business.words.join(" ")} ${
    filters.industryText ?? ""
  }`.trim();
  const businessKnown =
    filters.business.key !== "any" || Boolean((filters.industryText ?? "").trim());
  const findings = evaluateHardLimits(
    limits,
    {
      annualRevenue: filters.annualRevenue,
      employeeCount: filters.employeeCount,
      ownerAge: filters.ownerAge,
      ownerAgeBand: filters.ownerAgeBand,
      monthsInBusiness: filters.monthsInBusiness,
      hasRequiredLicenses: filters.hasRequiredLicenses,
      industryText: businessKnown ? businessText : "",
    },
    { subject: "This program" },
  );
  const blocked = findings.find((finding) => finding.severity === "block");
  if (blocked) return { status: "no", reason: blocked.message };
  if (askForMissing) {
    const missing = findings.find((finding) => finding.severity === "unknown");
    if (missing) {
      return {
        status: "fix",
        reason: `Tell us your ${missing.missingLabel ?? "eligibility details"}. ${missing.message}`,
        missing: missing.missingLabel ?? missing.fact ?? "eligibility fact",
      };
    }
  }
  return { status: "ok" };
}

export function filtersWithQuizFacts(
  filters: PreviewFilters,
  answers: Readonly<Record<string, unknown>>,
): PreviewFilters {
  const facts = previewHardFacts(answers);
  return {
    ...filters,
    ...facts,
    ...(facts.monthsInBusiness === undefined && filters.monthsInBusiness !== undefined
      ? { monthsInBusiness: filters.monthsInBusiness }
      : {}),
  };
}

/**
 * A town or county restriction, checked against the place the visitor gave.
 *
 * The same rule as the grant feed: a local program stays out unless the visitor
 * names a matching town or county.
 */
function placeFits(row: PreviewProgram, location: string | undefined): boolean {
  const cities = (row.cities ?? []).filter(Boolean);
  const counties = (row.counties ?? []).filter(Boolean);
  if (!cities.length && !counties.length) return true;
  const parsed = parseLocation(location);
  const cityKnown = Boolean(parsed.city);
  const countyKnown = Boolean(parsed.county);
  const cityOk = !cities.length || (cityKnown && placeNameMatches(cities, parsed.city));
  const countyOk = !counties.length || (countyKnown && placeNameMatches(counties, parsed.county));
  // A town- or county-only program is not for every visitor. Without a place,
  // the app cannot say the founder is inside the fence, so it stays out of the
  // match list instead of being offered to the whole country.
  if (!cityKnown && !countyKnown) return false;
  if (cities.length && counties.length) {
    // A town or county match is enough. A known town outside the list does not
    // prove the county is inside, so it does not qualify without the county.
    return cityOk || countyOk;
  }
  if (cities.length) return cityKnown && cityOk;
  return countyKnown && countyOk;
}

/**
 * A stated minimum age for the business. A new business is kept away from a
 * program that wants 12 months of trading; an unknown age keeps it, because the
 * visitor may still qualify.
 */
function ageFits(row: PreviewProgram, monthsInBusiness: number | null | undefined): boolean {
  const required = row.minMonthsInBusiness;
  if (!required || required <= 0) return true;
  if (monthsInBusiness === null || monthsInBusiness === undefined) return true;
  return monthsInBusiness >= required;
}

/** Why a program is a match, hard to win, or not for this visitor at all. */
export function classify(row: PreviewProgram, filters: PreviewFilters): MatchSection {
  const day = filters.today ?? localToday();
  if (row.close_date && row.close_date.slice(0, 10) < day) return "no";
  if (row.openDate && row.openDate.slice(0, 10) > day) return "no";
  if (!applicantAllowsForProfit(row)) return "no";
  if (!tradeFits(row, filters.business)) return "no";
  // A card with no amount and no close date is not money an owner can plan on.
  if (!row.amount_max && !row.close_date) return "hard";
  // A real date or a rolling window is money an owner can plan on. A row with
  // an amount but no date is not a match; it stays in the hard list with the
  // funder's own "check current cycle" line.
  if (!row.close_date && row.is_rolling !== true) return "hard";
  // Some programs pay a training partner or a city, not one business. The card
  // says so; it must not sit in the match list with a Start Draft link.
  if (
    row.audience_note &&
    /not (?:to|for) (?:one|a single) (?:small )?business|training and workforce partners|awards? go(?:es)? to/iu.test(
      row.audience_note,
    )
  ) {
    return "hard";
  }
  const region = regionFor(row);
  if (region.scope === "unstated") return "hard";
  if (!regionFits(row, filters.state)) return "no";
  if (!placeFits(row, filters.location)) return "no";
  if (!ageFits(row, filters.monthsInBusiness)) return "no";
  if (hardLimitVerdict(row, filters, false).status === "no") return "no";
  if (!ownerFits(row, filters.owner)) return "hard";
  const form = fundingFormFor(row);
  if (filters.fundingForm === "reimbursement" && form !== "reimbursement") return "no";
  if (filters.fundingForm === "cash" && form !== "cash") return "no";
  if (filters.matchRequired === "required" && row.match_required !== true) return "no";
  if (filters.matchRequired === "none" && row.match_required === true) return "no";
  // A cost-share program stays hidden until the visitor asks for one.
  if (filters.matchRequired === "any" && row.match_required === true) return "no";
  if (filters.closesThisMonth) {
    if (!row.close_date) return "no";
    if (row.close_date.slice(0, 7) !== (filters.today ?? localToday()).slice(0, 7)) return "no";
  }
  return "match";
}

export function applyFilters<T extends PreviewProgram>(
  rows: readonly T[],
  filters: PreviewFilters,
): { matches: T[]; hard: T[]; total: number } {
  const matches: T[] = [];
  const hard: T[] = [];
  for (const row of rows) {
    const section = classify(row, filters);
    if (section === "match") matches.push(row);
    else if (section === "hard") hard.push(row);
  }
  const byAmount = (a: PreviewProgram, b: PreviewProgram) =>
    (b.amount_max ?? 0) - (a.amount_max ?? 0);
  const byClosing = (a: PreviewProgram, b: PreviewProgram) =>
    String(a.close_date ?? "9999").localeCompare(String(b.close_date ?? "9999"));
  const sort = filters.sort === "amount" ? byAmount : byClosing;
  matches.sort(sort);
  hard.sort(sort);
  return { matches, hard, total: rows.length };
}

export type GuestReadiness = "fit" | "fix" | "not_eligible";

export type GuestReadinessResult = {
  readiness: GuestReadiness;
  /** One plain sentence, shown on the card. */
  reason: string;
  /** The missing fact or file, when there is one. */
  missing?: string;
  /** The exact files that block eligibility, when there are one or two. */
  missingDocuments?: string[];
};

export type GuestFilterGroups<T extends PreviewProgram> = {
  fitsNow: T[];
  fixFirst: T[];
  notEligible: T[];
  total: number;
  details: Record<string, GuestReadinessResult>;
};

function ownerIsUnknown(owner: OwnerFilter): boolean {
  const values = Array.isArray(owner) ? owner : [owner as OwnerType];
  return values.length === 0 || values.every((value) => value === "any");
}

function audienceIsPartnerOnly(row: PreviewProgram): boolean {
  return Boolean(
    row.audience_note &&
    /not (?:to|for) (?:one|a single) (?:small )?business|training and workforce partners|awards? go(?:es)? to/iu.test(
      row.audience_note,
    ),
  );
}

/**
 * The same published rules as the signed-in feed, plus the guest's legal setup.
 * A wrong state, trade or date is left out of the list; a rule the guest can fix
 * or fails goes to the matching readiness group with one plain reason.
 */
export function classifyGuest(
  row: PreviewProgram,
  filters: PreviewFilters,
): GuestReadinessResult | null {
  const day = filters.today ?? localToday();
  if (row.close_date && row.close_date.slice(0, 10) < day) return null;
  if (row.openDate && row.openDate.slice(0, 10) > day) return null;
  if (!tradeFits(row, filters.business)) return null;
  const region = regionFor(row);
  if (!regionFits(row, filters.state)) return null;
  const fenced = Boolean((row.cities ?? []).length || (row.counties ?? []).length);
  const parsedPlace = parseLocation(filters.location ?? "");
  let locationFix: GuestReadinessResult | null = null;
  if (fenced) {
    if (!parsedPlace.city && !parsedPlace.county) {
      locationFix = {
        readiness: "fix",
        reason: "Add your town or county to check this program's location rule.",
        missing: "city or county",
      };
    } else if (!placeFits(row, filters.location)) {
      return null;
    }
  }

  const form = fundingFormFor(row);
  if (filters.fundingForm === "reimbursement" && form !== "reimbursement") return null;
  if (filters.fundingForm === "cash" && form !== "cash") return null;
  if (filters.matchRequired === "required" && row.match_required !== true) return null;
  if (filters.matchRequired === "none" && row.match_required === true) return null;
  // Cost-share programs are hidden unless the visitor explicitly chose the
  // "Match required" filter.
  if (filters.matchRequired === "any" && row.match_required === true) return null;
  if (filters.closesThisMonth) {
    if (!row.close_date) return null;
    if (row.close_date.slice(0, 7) !== day.slice(0, 7)) return null;
  }
  if (audienceIsPartnerOnly(row)) {
    return {
      readiness: "not_eligible",
      reason: row.audience_note ?? "The award does not go to one small business.",
    };
  }

  let fix: GuestReadinessResult | null = locationFix;
  let notEligible: GuestReadinessResult | null = null;

  // The record's own applicant list decides the legal-setup rule.
  const hasEntityRule = (row.eligible_entity_types ?? []).some((value) => value.trim());
  if (hasEntityRule) {
    const result = entityFit(row, filters.entityType ?? null);
    if (result.status === "no") {
      notEligible = {
        readiness: "not_eligible",
        reason: result.reason ?? "Your legal setup does not meet the Funder's applicant rule.",
      };
    } else if (result.status === "fix") {
      fix = {
        readiness: "fix",
        reason: result.reason ?? "Tell us your legal setup.",
        ...(result.missing ? { missing: result.missing } : {}),
      };
    }
  } else if (
    !applicantAllowsForProfit(row) &&
    !(
      filters.entityType === "nonprofit" &&
      /nonprofit|501|charit/iu.test(row.eligibility_line ?? "")
    )
  ) {
    notEligible = {
      readiness: "not_eligible",
      reason: "The Funder does not name for-profit businesses as eligible.",
    };
  }

  // Owner set-asides. No identity answer means the rule is unknown, not a no.
  const restriction = restrictionLine(row);
  if (restriction) {
    if (ownerIsUnknown(filters.owner)) {
      fix ??= {
        readiness: "fix",
        reason: `Tell us whether you meet this owner rule: ${restriction}`,
        missing: "ownership",
      };
    } else if (!ownerFits(row, filters.owner)) {
      notEligible = {
        readiness: "not_eligible",
        reason: `This program is for ${restriction}`,
      };
    }
  }

  // Operating age. Pre-launch is 0 months; a minimum above that is a no.
  const requiredMonths = row.minMonthsInBusiness ?? 0;
  if (requiredMonths > 0) {
    const months = filters.monthsInBusiness;
    if (months === null || months === undefined) {
      fix ??= {
        readiness: "fix",
        reason: `Tell us how long the business has been open. This program requires at least ${requiredMonths} months.`,
        missing: "business age",
      };
    } else if (months < requiredMonths) {
      notEligible = {
        readiness: "not_eligible",
        reason: `This program requires a business open at least ${requiredMonths} months.`,
      };
    }
  }

  const hardLimit = hardLimitVerdict(row, filters, true);
  if (hardLimit.status === "no") {
    notEligible = {
      readiness: "not_eligible",
      reason:
        hardLimit.reason ?? "Your business does not meet the Funder's stated eligibility limit.",
    };
  } else if (hardLimit.status === "fix") {
    fix ??= {
      readiness: "fix",
      reason: hardLimit.reason ?? "Answer one more question to check this program's limit.",
      ...(hardLimit.missing ? { missing: hardLimit.missing } : {}),
    };
  }

  if (notEligible) return notEligible;

  if (region.scope === "unstated") {
    fix ??= {
      readiness: "fix",
      reason: "The Funder does not state where the program applies. Check the Funder's page.",
      missing: "location rule",
    };
  }
  if (!row.close_date && row.is_rolling !== true) {
    fix ??= {
      readiness: "fix",
      reason: "The Funder does not state a deadline. Check the current cycle.",
      missing: "deadline",
    };
  }
  if (!row.amount_max && !row.close_date) {
    fix ??= {
      readiness: "fix",
      reason: "The Funder states no award amount and no deadline. Check the Funder's page.",
      missing: "award details",
    };
  }
  if (row.match_required === true && filters.matchRequired !== "required") {
    fix ??= {
      readiness: "fix",
      reason: "This program requires a cost share or match. Check that you can provide it.",
      missing: "match",
    };
  }
  if (row.ein_status === "required") {
    fix ??= {
      readiness: "fix",
      reason: "This program requires an EIN. You need one before you apply.",
      missing: "EIN",
    };
  }
  const documents = documentsFor(row);
  if (documents.length) {
    const docNames =
      documents.length <= 2 ? documents.join(" and ") : documents.slice(0, 3).join(", ");
    fix ??= {
      readiness: "fix",
      reason:
        documents.length <= 2
          ? `Missing ${documents.length === 1 ? "1 document" : "2 documents"}: ${docNames}.`
          : `Prepare the required files: ${docNames}.`,
      missing: documents.length <= 2 ? docNames : "required attachments",
      ...(documents.length <= 2 ? { missingDocuments: documents } : {}),
    };
  }
  if (fix) return fix;
  return { readiness: "fit", reason: eligibilityLine(row) };
}

/**
 * Split guest results into Fits now and Fix this first. A grant the guest is
 * not eligible for is dropped, never shown. A grant missing only one or two
 * documents stays in Fix this first so the card names those documents. Every
 * group is ordered by close date, never by award size.
 */
export function applyGuestFilters<T extends PreviewProgram>(
  rows: readonly T[],
  filters: PreviewFilters,
): GuestFilterGroups<T> {
  const fitsNow: T[] = [];
  const fixFirst: T[] = [];
  const notEligible: T[] = [];
  const details: Record<string, GuestReadinessResult> = {};
  for (const row of rows) {
    const result = classifyGuest(row, filters);
    if (!result || result.readiness === "not_eligible") continue;
    details[row.id] = result;
    if (result.readiness === "fit") fitsNow.push(row);
    else fixFirst.push(row);
  }
  const byClosing = (a: PreviewProgram, b: PreviewProgram) =>
    String(a.close_date ?? "9999").localeCompare(String(b.close_date ?? "9999")) ||
    a.id.localeCompare(b.id);
  fitsNow.sort(byClosing);
  fixFirst.sort(byClosing);
  return { fitsNow, fixFirst, notEligible, total: rows.length, details };
}

/** States with at least one checked, state-fenced program. */
export function verifiedStates(rows: readonly PreviewProgram[]): Set<string> {
  const codes = new Set<string>();
  for (const row of rows) {
    const region = regionFor(row);
    if (region.scope === "state" || region.scope === "states") {
      for (const code of region.states) codes.add(code);
    }
  }
  return codes;
}
