import type { FundingForm, PreviewProgram, PreviewRegion } from "@/lib/grants/preview-ranking";
import { parseLocation, placeNameMatches } from "@/lib/grants-gov/rules";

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
    words: ["software", "saas", "app", "technology", "developer", "it services", "data"],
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
  let best = businessFor("any");
  let bestScore = 0;
  for (const type of PREVIEW_BUSINESSES) {
    if (type.key === "any") continue;
    const score = type.words.filter((word) => text.includes(word)).length;
    if (score > bestScore) {
      best = type;
      bestScore = score;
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
  const region = regionFor(row);
  if (region.scope === "nationwide") return "Nationwide";
  if (region.scope === "unstated") return "Scope not stated";
  // A town or county fence is the useful fact on the card: "Davenport only"
  // tells a founder in another town that the program is not for them.
  const cities = (row.cities ?? []).filter(Boolean);
  const counties = (row.counties ?? []).filter(Boolean);
  if (cities.length && !counties.length) return `${cities.map(placeTitle).join(", ")} only`;
  if (counties.length && !cities.length) return `${counties.map(placeTitle).join(", ")} only`;
  if (cities.length && counties.length) {
    return `${cities.map(placeTitle).join(", ")} or ${counties.map(placeTitle).join(", ")} only`;
  }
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
): string {
  if (!iso) return rolling ? "Rolling applications — check the next cycle" : "Deadline not stated";
  const date = localDate(iso);
  if (!date) return "Deadline not stated";
  const left = daysLeft(iso, today);
  const written = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  if (left === null) return `Closes ${written}`;
  if (left < 0) return "Closed — check the next cycle";
  if (left === 0) return `Closes today · ${written}`;
  if (left <= 90) return `Closes ${written} · in ${left} day${left === 1 ? "" : "s"}`;
  return `Closes ${written}`;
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

/** One line about the EIN rule, with silence kept as "not stated". */
export function einStatusLabel(status: PreviewProgram["ein_status"]): string {
  if (status === "required") return "Required";
  if (status === "not_required") return "Not needed";
  return "Not stated";
}

export type MatchSection = "match" | "hard" | "no";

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
};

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
  if (!ownerFits(row, filters.owner)) return "hard";
  const form = fundingFormFor(row);
  if (filters.fundingForm === "reimbursement" && form !== "reimbursement") return "no";
  if (filters.fundingForm === "cash" && form !== "cash") return "no";
  if (filters.matchRequired === "required" && row.match_required !== true) return "no";
  if (filters.matchRequired === "none" && row.match_required === true) return "no";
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
