/**
 * The twenty sectors of the North American Industry Classification System, and
 * which discovery situation finds money for each.
 *
 * NAICS 2022 is the federal standard: 20 two-digit sectors covering 2,125 codes
 * (96 subsectors, 308 industry groups, 689 five-digit industries and 1,012
 * six-digit national industries). AutoGrant groups a business into one of these
 * sectors, then serves it the situations listed here, so every sector has at
 * least one funder feed behind it.
 *
 * `matchWords` are words an applicant or a funder actually types or prints;
 * `topics` and `naics` are what the directory query searches for.
 */

/** Applicant situations that are not tied to an industry (population-based). */
export const CROSS_CUTTING_SITUATIONS = Object.freeze([
  "youth",
  "recovery",
  "reentry",
  "local-government",
  "company-grants",
]);

export const NAICS_SECTORS = Object.freeze(
  [
    {
      code: "11",
      label: "Agriculture, Forestry, Fishing and Hunting",
      choice: "Farm, ranch, forestry or fishing",
      naics: ["111", "112", "113", "114", "115"],
      topics: ["agriculture", "farm", "producer", "forestry", "fishing"],
      matchWords: ["farm", "agri", "agricult", "ranch", "producer", "forest", "fish"],
      situations: ["agriculture", "food-security"],
    },
    {
      code: "21",
      label: "Mining, Quarrying, and Oil and Gas Extraction",
      choice: "Mining, quarrying or oil and gas",
      naics: ["211", "212", "213"],
      topics: ["mining", "quarrying", "oil and gas", "extraction"],
      matchWords: ["mining", "quarry", "oil and gas", "drilling", "extraction"],
      situations: ["mining"],
    },
    {
      code: "22",
      label: "Utilities",
      choice: "Utilities (water, power, waste)",
      naics: ["221"],
      topics: ["utilities", "water", "power", "wastewater", "renewable energy"],
      matchWords: ["utilit", "water system", "electric", "solar", "renewable", "energy"],
      situations: ["utilities", "clean-energy"],
    },
    {
      code: "23",
      label: "Construction",
      choice: "Construction or specialty trades",
      naics: ["236", "237", "238"],
      topics: ["construction", "contracting", "trades", "renovation"],
      matchWords: [
        "construction",
        "contractor",
        "trades",
        "renovat",
        "plumb",
        "carpent",
        "roofing",
      ],
      situations: ["construction", "housing", "main-street"],
    },
    {
      code: "31-33",
      label: "Manufacturing",
      choice: "Manufacturing or food production",
      naics: ["311", "312", "321", "325", "332", "333", "336", "339"],
      topics: ["manufacturing", "fabrication", "machining", "food production"],
      matchWords: ["manufactur", "fabricat", "machin", "weld", "factory", "assembly"],
      situations: ["manufacturing", "food-business"],
    },
    {
      code: "42",
      label: "Wholesale Trade",
      choice: "Wholesale or distribution",
      naics: ["423", "424", "425"],
      topics: ["wholesale", "distribution", "supplier", "reseller"],
      matchWords: ["wholesale", "distribut", "supplier", "reseller"],
      situations: ["wholesale"],
    },
    {
      code: "44-45",
      label: "Retail Trade",
      choice: "Retail shop or online store",
      naics: ["441", "444", "445", "448", "455", "456", "459"],
      topics: ["retail", "store", "ecommerce", "shop", "small business"],
      matchWords: ["retail", "shop", "store", "boutique", "commerce", "merchandis"],
      situations: ["retail", "main-street"],
    },
    {
      code: "48-49",
      label: "Transportation and Warehousing",
      choice: "Trucking, delivery, warehousing or logistics",
      naics: ["484", "485", "488", "492", "493"],
      topics: ["transportation", "trucking", "logistics", "warehousing", "freight"],
      matchWords: [
        "transport",
        "truck",
        "logistic",
        "freight",
        "delivery",
        "warehous",
        "rideshare",
      ],
      situations: ["transportation"],
    },
    {
      code: "51",
      label: "Information",
      choice: "Software, media, publishing or telecom",
      naics: ["5415", "512", "513", "516", "517", "519"],
      topics: [
        "software",
        "technology",
        "media",
        "publishing",
        "telecommunications",
        "data",
        "digital",
      ],
      matchWords: [
        "software",
        "saas",
        "tech",
        "digital",
        "media",
        "publish",
        "broadcast",
        "telecom",
        "film",
        "music",
        "data",
      ],
      situations: ["technology", "media"],
    },
    {
      code: "52",
      label: "Finance and Insurance",
      choice: "Finance, insurance or bookkeeping",
      naics: ["522", "523", "524", "525"],
      topics: ["finance", "insurance", "bookkeeping", "lending", "financial literacy"],
      matchWords: ["financ", "insurance", "bookkeep", "accounting", "tax prep", "lending"],
      situations: ["finance"],
    },
    {
      code: "53",
      label: "Real Estate and Rental and Leasing",
      choice: "Real estate, rental or property",
      naics: ["531"],
      topics: ["real estate", "rental", "property", "leasing"],
      matchWords: ["real estate", "rental", "property", "landlord", "leasing", "self storage"],
      situations: ["real-estate"],
    },
    {
      code: "54",
      label: "Professional, Scientific, and Technical Services",
      choice: "Professional or technical services (consulting, design, legal, IT)",
      naics: ["5411", "5412", "5413", "5415", "5416", "5418", "5419"],
      topics: ["consulting", "design", "engineering", "marketing", "technical assistance"],
      matchWords: [
        "consult",
        "design",
        "legal",
        "law",
        "engineer",
        "architect",
        "market",
        "advertis",
        "technical service",
      ],
      situations: ["professional-services"],
    },
    {
      code: "55",
      label: "Management of Companies and Enterprises",
      choice: "A holding company managing other businesses",
      naics: ["551"],
      topics: ["holding company", "management", "small business investment"],
      matchWords: ["holding company", "parent company", "management of companies"],
      situations: ["management-company"],
    },
    {
      code: "56",
      label: "Administrative and Support and Waste Management",
      choice: "Administrative, staffing, cleaning or waste services",
      naics: ["561", "562"],
      topics: ["staffing", "cleaning", "security", "waste", "administrative support"],
      matchWords: [
        "staffing",
        "cleaning",
        "janitor",
        "security guard",
        "waste",
        "landscap",
        "call center",
        "administrative",
      ],
      situations: ["business-support"],
    },
    {
      code: "61",
      label: "Educational Services",
      choice: "School, tutoring or training",
      naics: ["611"],
      topics: ["education", "tutoring", "training", "school", "workforce"],
      matchWords: ["education", "school", "tutor", "training", "curriculum", "academy"],
      situations: ["education", "workforce"],
    },
    {
      code: "62",
      label: "Health Care and Social Assistance",
      choice: "Health care, wellness, child care or social assistance",
      naics: ["621", "622", "623", "624"],
      topics: ["health", "clinic", "wellness", "child care", "social services"],
      matchWords: [
        "health",
        "medical",
        "clinic",
        "wellness",
        "therap",
        "nursing",
        "child care",
        "childcare",
        "social service",
        "home care",
      ],
      situations: ["health", "childcare"],
    },
    {
      code: "71",
      label: "Arts, Entertainment, and Recreation",
      choice: "Arts, entertainment or recreation",
      naics: ["711", "712", "713"],
      topics: ["arts", "entertainment", "recreation", "creative"],
      matchWords: [
        "art",
        "creative",
        "music",
        "theater",
        "theatre",
        "film",
        "museum",
        "recreation",
        "fitness",
      ],
      situations: ["arts"],
    },
    {
      code: "72",
      label: "Accommodation and Food Services",
      choice: "Restaurant, bar, hotel or catering",
      naics: ["721", "722"],
      topics: ["restaurant", "hospitality", "hotel", "catering", "tourism"],
      matchWords: [
        "restaurant",
        "food service",
        "catering",
        "cafe",
        "bakery",
        "hotel",
        "hospitality",
        "tourism",
      ],
      situations: ["hospitality", "food-business", "main-street"],
    },
    {
      code: "81",
      label: "Other Services (except Public Administration)",
      choice: "Repair, salon, car wash, laundry or other personal services",
      naics: ["811", "812", "813", "8111", "8112", "8113", "8121", "8122", "8123", "8129"],
      topics: ["repair", "personal care", "salon", "laundry", "cleaning", "nonprofit"],
      // People name the business they want to open, not the NAICS sector. Every
      // main-street service business has to reach this sector, or its owner sees
      // an empty feed.
      matchWords: [
        "repair",
        "salon",
        "barber",
        "beauty",
        "laundry",
        "laundromat",
        "car wash",
        "carwash",
        "detailing",
        "dry clean",
        "auto repair",
        "mechanic",
        "body shop",
        "oil change",
        "tailor",
        "pet groom",
        "tattoo",
        "shoe repair",
        "upholster",
        "funeral",
        "nonprofit",
        "non-profit",
        "church",
        "membership",
      ],
      situations: ["personal-services", "nonprofit", "main-street"],
    },
    {
      code: "92",
      label: "Public Administration",
      choice: "Public agency or civic organization",
      naics: ["921", "922", "923", "924", "925", "926", "927", "928"],
      topics: ["public administration", "civic", "municipal", "community development"],
      matchWords: ["public agency", "municipal", "civic", "government", "tribal government"],
      situations: ["civic"],
    },
  ].map((sector) => Object.freeze(sector)),
);

export function sectorForCode(code) {
  const wanted = String(code ?? "").trim();
  return NAICS_SECTORS.find((sector) => sector.code === wanted) ?? null;
}

/**
 * The sector an industry code belongs to. NAICS prints three sectors as ranges
 * (31-33 manufacturing, 44-45 retail, 48-49 transportation), so a six-digit code
 * has to be grouped before it can find its sector.
 */
export function sectorForIndustryCode(code) {
  const prefix = String(code ?? "")
    .trim()
    .slice(0, 2);
  if (!/^\d{2}$/u.test(prefix)) return null;
  const group = ["31", "32", "33"].includes(prefix)
    ? "31-33"
    : ["44", "45"].includes(prefix)
      ? "44-45"
      : ["48", "49"].includes(prefix)
        ? "48-49"
        : prefix;
  return sectorForCode(group);
}

/** Every situation key any sector points at, sorted. */
export function coveredSituationKeys() {
  return [...new Set(NAICS_SECTORS.flatMap((sector) => sector.situations))].sort();
}

/**
 * A sector with no situation behind it, or a situation that names no sector and
 * is not population-based, has no funder feed of its own. Returns null when the
 * mapping is complete, otherwise the first problem found.
 */
export function coverageProblem(situationKeys, gatedSituationKeys = []) {
  const known = new Set(situationKeys);
  const gated = new Set(gatedSituationKeys);
  for (const sector of NAICS_SECTORS) {
    if (!sector.situations.length) return `sector ${sector.code} has no situation`;
    for (const key of sector.situations) {
      if (!known.has(key)) return `sector ${sector.code} names unknown situation ${key}`;
    }
  }
  const served = new Set(coveredSituationKeys());
  for (const key of known) {
    if (served.has(key) || gated.has(key) || CROSS_CUTTING_SITUATIONS.includes(key)) continue;
    return `situation ${key} belongs to no sector`;
  }
  return null;
}
