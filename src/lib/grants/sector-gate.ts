import {
  NAICS_SECTORS,
  sectorForIndustryCode,
} from "../../../supabase/functions/_shared/industry-coverage.mjs";

/**
 * Sector gating for grant listings.
 *
 * The stored catalog has no industry column. Discovery rows carry their
 * situation in the row id and, for award records, at the front of the title.
 * Curated and federal rows name their trade in the title. This module turns
 * those signals into NAICS sector codes, so a construction or restaurant
 * program can never be listed for a software or salon profile.
 */
export const SITUATION_LABELS = {
  "black-owned": "Black and African American founders",
  "african-diaspora": "African diaspora founders",
  "hispanic-owned": "Hispanic and Latino founders",
  "asian-owned": "Asian American founders",
  "pacific-islander": "Pacific Islander founders",
  indigenous: "Native American and Indigenous founders",
  mena: "Middle Eastern and North African founders",
  "women-owned": "Women-owned businesses",
  "lgbtq-owned": "LGBTQ+ founders",
  "veteran-owned": "Veteran-owned businesses",
  "military-spouse": "Military spouse founders",
  "disability-owned": "Businesses owned by people with disabilities",
  "immigrant-owned": "Immigrant and refugee founders",
  rural: "Rural businesses",
  "low-income": "Low-income and HUBZone founders",
  "student-founder": "Student and young founders",
  "justice-impacted": "Reentry and second-chance founders",
  youth: "Young and opportunity youth",
  recovery: "Recovery and substance-use workforce",
  reentry: "Reentry and second-chance work",
  agriculture: "Farming and food producers",
  "food-security": "Food access and nutrition",
  childcare: "Child care businesses",
  manufacturing: "Small manufacturers",
  construction: "Construction and trades",
  arts: "Arts, media and creative businesses",
  "clean-energy": "Clean energy and climate",
  housing: "Housing and community development",
  health: "Health and behavioral health",
  workforce: "Workforce and job training",
  technology: "Software, data and technology",
  mining: "Mining, quarrying and extraction",
  utilities: "Utilities and water systems",
  wholesale: "Wholesale and distribution",
  retail: "Retail shops and online stores",
  transportation: "Trucking, delivery and logistics",
  media: "Media, publishing and broadcasting",
  finance: "Finance, insurance and bookkeeping",
  "real-estate": "Real estate, rental and property",
  "professional-services": "Professional and technical services",
  "management-company": "Holding and management companies",
  "business-support": "Administrative, staffing and cleaning services",
  education: "Schools, tutoring and training",
  hospitality: "Restaurants, hotels and tourism",
  "personal-services": "Repair, salons, car washes and personal services",
  "food-business": "Bakeries, catering and food producers",
  "main-street": "Storefront, equipment and neighbourhood microgrants",
  "local-government": "City and county small business programs",
  "company-grants": "Company and corporate grants",
  nonprofit: "Nonprofits and membership organizations",
  civic: "Public agencies and civic organizations",
} as const;

export type SituationKey = keyof typeof SITUATION_LABELS;

const SITUATION_KEYS_BY_LENGTH = (Object.keys(SITUATION_LABELS) as SituationKey[]).sort(
  (left, right) => right.length - left.length,
);
const SITUATION_LABELS_BY_LENGTH = (
  Object.entries(SITUATION_LABELS) as Array<[SituationKey, string]>
).sort((left, right) => right[1].length - left[1].length);

/** NAICS sectors each discovery situation belongs to. Empty means open to all sectors. */
export function sectorCodesForSituationKey(key: string | null | undefined): string[] {
  if (!key) return [];
  return [
    ...new Set(
      NAICS_SECTORS.filter((sector) => (sector.situations as readonly string[]).includes(key)).map(
        (sector) => sector.code,
      ),
    ),
  ];
}

export type SectorLockInput = {
  id?: string | null | undefined;
  title?: string | null | undefined;
  sourceExternalId?: string | null | undefined;
  source_external_id?: string | null | undefined;
};

export type SectorLock = {
  codes: string[];
  label: string;
  situationKey?: SituationKey;
};

export type SectorProfile = {
  industry?: string | null | undefined;
  sectorCode?: string | null | undefined;
  naicsCode?: string | null | undefined;
  /** The founder's own story from Business basics. It adds trade words only. */
  story?: string | null | undefined;
};

const SECTOR_LABELS: Record<string, string> = {
  "11": "farming, fisheries or food production",
  "21": "mining or extraction",
  "22": "utilities or energy",
  "23": "construction or building trades",
  "31-33": "manufacturing or food production",
  "42": "wholesale or distribution",
  "44-45": "retail",
  "48-49": "transportation or logistics",
  "51": "software, data or media",
  "52": "finance or insurance",
  "53": "real estate or property",
  "54": "professional or technical services",
  "55": "holding or management companies",
  "56": "administrative, staffing or waste services",
  "61": "education or training",
  "62": "health, care or social services",
  "71": "arts or entertainment",
  "72": "restaurants, hotels or tourism",
  "81": "personal services or nonprofits",
  "92": "public administration or civic work",
};

/**
 * Words that clearly lock a listing to one trade or a small group of trades.
 * Only a title is read, never a long summary or a broad federal category such
 * as "Science and Technology", so a passing example cannot hide a generic grant
 * from everyone else.
 */
const SECTOR_PATTERNS: ReadonlyArray<readonly [readonly string[], RegExp]> = [
  [
    ["11"],
    /\b(?:farms?|farmers?|farming|ranch(?:es?|ing)?|agricultur\w*|agri[- ]?business\w*|agribusiness\w*|agri[- ]?food|crops?|livestock|dairy|orchards?|vineyards?|aquaculture|forestry|fisher(?:y|ies)|fishing|bycatch|beginning farmers?|food producers?)\b/iu,
  ],
  [["21"], /\b(?:mining|quarrying|quarries|extraction|mine safety|oil and gas|drilling)\b/iu],
  [
    ["22"],
    /\b(?:utilit(?:y|ies)|water systems?|wastewater|water infrastructure|clean energy|renewable energy|solar|wind (?:power|energy)|energy (?:efficiency|storage|density|technology|infrastructure|systems?|production)|building energy|weatherization|nuclear|electrification|batter(?:y|ies)|(?:power )?grid|geothermal|fuels?)\b/iu,
  ],
  [
    ["23"],
    /\b(?:construction|(?:construction|general|building) contractors?|building trades|skilled trades|remodeling|building remediation|brownfields?|plumbing|electrical|roofing|carpentry|hvac|highways?|roadways?|turnpike|(?:road|bridge)\s+(?:construction|repair|improvement|replacement|rehabilitation|project|safety)|rise local development)\b/iu,
  ],
  [["23", "53"], /\b(?:affordable )?housing (?:construction|development|rehabilitation)\b/iu],
  [["31-33", "72"], /\b(?:baker(?:y|ies)|catering|food trucks?|commercial kitchen)\b/iu],
  [
    ["31-33"],
    /\b(?:manufactur\w*|fabricat\w*|machining|welding|factory|assembly|food processing|food manufacturing|jewelry|jewellery|silversmith|handmade)\b/iu,
  ],
  [["42"], /\b(?:wholesale|distributors?|distribution|suppliers?|resellers?)\b/iu],
  [
    ["44-45"],
    /\b(?:retail(?:er|ers|ing)?|e-?commerce|online stores?|online shops?|boutiques?|jewelry|jewellery|etsy(?: sellers?)?|maker)\b/iu,
  ],
  // Storefront programs are a trade group. Main Street and downtown name a
  // district, so they belong to the geographic and district rules, not here.
  [["44-45", "72", "81", "23"], /\b(?:storefronts?|facade|façade)\b/iu],
  [
    ["48-49"],
    /\b(?:trucking|trucking business|freight|logistics|warehous\w*|transit|rideshare|couriers?|transportation|delivery service|rise local development)\b/iu,
  ],
  [
    ["51"],
    /\b(?:software|saas|tech start\w*|artificial intelligence|cybersecurity|data platform|app development|broadband|telecom\w*|media|publishing|broadcasting|quantum|qubit)\b/iu,
  ],
  [
    ["52"],
    /\b(?:finance|financial services|insurance|bookkeeping|accounting|lending|financial literacy)\b/iu,
  ],
  [
    ["53"],
    /\b(?:real estate|property management|landlord|leasing(?: company| business)?|rental (?:property|properties|company|business|housing))\b/iu,
  ],
  [
    ["54"],
    /\b(?:consulting|engineering services|architect\w*|marketing agency|technical services|legal services)\b/iu,
  ],
  [["55"], /\b(?:holding compan(?:y|ies)|parent compan(?:y|ies)|management compan(?:y|ies))\b/iu],
  [
    ["56"],
    /\b(?:staffing|janitorial|cleaning services|waste management|waste services|waste collection|recycling|landfill|sanitation|landscaping services|security guard|administrative support|call center)\b/iu,
  ],
  [
    ["61"],
    /\b(?:schools?|teachers?|teaching|tutoring|educational services|education services|workforce training|job training|workforce development|curriculum)\b/iu,
  ],
  [
    ["62"],
    /\b(?:healthcare|health care|health|medical|biotech\w*|biomedical|life sciences?|pharma\w*|clinics?|dental|behavioral health|mental health|child ?care|daycare|preschool|social services?|nursing|hospitals?|disability services?|unaccompanied (?:alien )?children|refugee resettlement|foster care|child welfare|home study|post-release services|residential services)\b/iu,
  ],
  [
    ["71"],
    /\b(?:artists?|arts?|creative|music(?:ians?)?|theat(?:er|re)|film|museums?|entertainment|recreation|performing arts)\b/iu,
  ],
  [
    ["72"],
    /\b(?:restaurants?|hospitality|hotels?|motels?|tourism|catering|food service|cafes?|(?:wine|cocktail|sports|beer|neighborhood) bars?|bar and grill|brewer(?:y|ies)|resorts?|dining)\b/iu,
  ],
  [
    ["81"],
    /\b(?:salons?|barbers?(?:hop)?|hair|braid(?:ing|ers?)?|beauty|nails?|spa|personal care|personal services|laundr(?:y|omat)|dry cleaning|car ?wash|auto detailing|(?:auto|automotive|car|truck|motorcycle) repair(?: shops?)?|auto ?shops?|body shop|oil change|mechanic(?:s)?|repair services?|tailors?|pet groom\w*|tattoo|nonprofits?|non-profits?|membership organizations?|community organizations?)\b/iu,
  ],
  [
    ["92"],
    /\b(?:public administration|municipal(?:ity|ities)?|civic engagement|tribal government|public agencies?|iowaccess)\b/iu,
  ],
];

function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** All NAICS sector codes clearly named by the text. */
export function sectorCodesForText(text: string | null | undefined): string[] {
  const value = String(text ?? "").trim();
  if (!value) return [];
  const found: string[] = [];
  for (const [codes, pattern] of SECTOR_PATTERNS) {
    if (!pattern.test(value)) continue;
    for (const code of codes) if (!found.includes(code)) found.push(code);
  }
  return found;
}

/** The discovery situation a stored row was built for, from its id or title prefix. */
export function situationKeyForListing(
  input: Pick<SectorLockInput, "id" | "title"> & {
    sourceExternalId?: string | null | undefined;
    source_external_id?: string | null | undefined;
  },
): SituationKey | null {
  const externalId = String(input.sourceExternalId ?? input.source_external_id ?? "").trim();
  if (externalId) {
    const prefix = externalId.split(":")[0] ?? "";
    if (prefix in SITUATION_LABELS) return prefix as SituationKey;
  }

  const id = String(input.id ?? "")
    .trim()
    .toLowerCase();
  for (const prefix of ["web-", "discovered-", "foundation-"]) {
    if (!id.startsWith(prefix)) continue;
    const rest = id.slice(prefix.length);
    for (const key of SITUATION_KEYS_BY_LENGTH) {
      if (rest === key || rest.startsWith(`${key}-`)) return key;
    }
  }

  const title = String(input.title ?? "").trim();
  if (title) {
    const lower = title.toLowerCase();
    for (const [key, label] of SITUATION_LABELS_BY_LENGTH) {
      const wanted = label.toLowerCase();
      if (!lower.startsWith(wanted)) continue;
      const after = title.slice(label.length).trimStart();
      if (/^[:–—-]/.test(after)) return key;
    }
  }
  return null;
}

/**
 * The sector lock for a listing, or null when the listing is open to every
 * sector. An id or title prefix naming a sector situation wins first; otherwise
 * strong trade words in the title or categories lock the listing.
 */
export function sectorLockForListing(input: SectorLockInput): SectorLock | null {
  const title = String(input.title ?? "").trim();
  const key = situationKeyForListing({
    id: input.id,
    title,
    ...(input.sourceExternalId !== undefined ? { sourceExternalId: input.sourceExternalId } : {}),
    ...(input.source_external_id !== undefined
      ? { source_external_id: input.source_external_id }
      : {}),
  });
  if (key) {
    const codes = sectorCodesForSituationKey(key);
    if (codes.length > 0) {
      return {
        codes,
        label: SITUATION_LABELS[key],
        situationKey: key,
      };
    }
  }

  const titleCodes = sectorCodesForText(title);
  if (titleCodes.length > 0) {
    return {
      codes: titleCodes,
      label: SECTOR_LABELS[titleCodes[0] ?? ""] ?? "another industry",
    };
  }
  return null;
}

/** NAICS sector codes a profile belongs to, using its prose industry and code. */
export function profileSectorCodes(profile: SectorProfile): string[] {
  const codes: string[] = [];
  const add = (code: string | null | undefined) => {
    if (code && !codes.includes(code)) codes.push(code);
  };
  add(sectorForIndustryCode(profile.naicsCode ?? "")?.code ?? null);

  const industry = String(profile.industry ?? "").trim();
  if (industry) {
    for (const sector of NAICS_SECTORS) {
      const match = new RegExp(
        `(?:^|[^a-z0-9])(?:${sector.matchWords.map(escapePattern).join("|")})`,
        "iu",
      );
      if (match.test(industry)) add(sector.code);
    }
    for (const code of sectorCodesForText(industry)) add(code);
  }
  // A story only unlocks the clear trade patterns it names ("I am a mechanic"),
  // so a vague industry label does not hide the founder's own trade.
  const story = String(profile.story ?? "").trim();
  if (story) {
    for (const code of sectorCodesForText(story)) add(code);
  }

  // Federal sector codes with one clear industry meaning help when the
  // profile's industry is short.
  if (profile.sectorCode === "ST") add("51");
  if (profile.sectorCode === "AG") {
    add("11");
    add("31-33");
    add("72");
  }
  if (profile.sectorCode === "HL") add("62");
  return codes;
}

/** True when a sector-locked listing fits the profile's own sector codes. */
export function sectorLockMatchesProfile(lock: SectorLock | null, profile: SectorProfile): boolean {
  if (!lock) return true;
  const codes = profileSectorCodes(profile);
  return lock.codes.some((code) => codes.includes(code));
}

/** Plain reason shown when the sector gate removes a listing. */
export function sectorMismatchReason(lock: SectorLock): string {
  const label = (lock.label || SECTOR_LABELS[lock.codes[0] ?? ""] || "another industry")
    .toLowerCase()
    .replace(/[.\s]+$/u, "");
  return `This program is for ${label}. The profile sector and industry do not match that field.`;
}
