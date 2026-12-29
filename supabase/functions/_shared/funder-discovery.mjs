// Funder discovery from public records and the funders' own live pages.
//
// The directory used to grow one hand-written row at a time: a new situation
// (reentry, immigrants, recovery) appeared and somebody had to find programs and
// type them in. This module flips the unit of maintenance. It keeps one entry per
// situation the quiz asks about, and each nightly run rebuilds the funders and
// programs for that situation from three free public sources:
//
//   1. USAspending award records — which agencies actually paid for this work.
//   2. ProPublica's IRS 990 index — which private foundations exist for it.
//   3. The funders' own pages, reached through a keyless web search — programs
//      that are live today, fetched and checked before anything is stored.
//
// Every row from every source passes `admissionProblem` before it can be written.
// That gate is the answer to "does this fit the rules": non-dilutive only, a real
// https page, a named funder, no invented deadline or amount, and demographic
// situations visible only to applicants who claimed them.
//
// What a record can and cannot claim is fixed here too. An award is money already
// spent; a 990 is a tax return; a fetched page is one page as of one date. None of
// them is an open application by itself, so discovered rows stay directory-only.

import { isNonDilutiveText, isNonDilutiveTitle } from "./repayable-policy.mjs";
import { isArticlePath, isJunkListingFunder, isJunkProgramPage } from "./listing-quality.mjs";

export { isJunkProgramPage };

export const SOURCE_SYSTEMS = Object.freeze({
  awards: "usaspending_discovery",
  foundations: "propublica_foundations",
  web: "web_discovery",
});

const USASPENDING_SEARCH = "https://api.usaspending.gov/api/v2/search/spending_by_award/";
const USASPENDING_AGENCY = "https://www.usaspending.gov/agency/";
const PROPUBLICA_API = "https://projects.propublica.org/nonprofits/api/v2";
const PROPUBLICA_ORG = "https://projects.propublica.org/nonprofits/organizations/";

/** Grant-type award codes only: block, formula, project and cooperative agreements. */
const GRANT_AWARD_TYPES = Object.freeze(["02", "03", "04", "05"]);

/**
 * One entry per situation the quiz asks about, never one per program. `tag` marks
 * situations that describe the applicant rather than the work: those rows are
 * gated behind the same strict-demographic rule as the rest of the directory, so
 * an applicant who never claimed the tag never sees them.
 *
 * Keys are stable: they are part of every generated row id.
 */
/**
 * The phrase federal award descriptions actually use for each demographic
 * situation. "Black-owned" appears in funder pages, almost never in an award
 * record, so asking USAspending for it would return nothing and look like there
 * is no federal money for that community.
 */
const FEDERAL_PHRASES = Object.freeze({
  "black-owned": "minority business enterprise",
  "african-diaspora": "minority business enterprise",
  "hispanic-owned": "minority business enterprise",
  "asian-owned": "minority business enterprise",
  "pacific-islander": "minority business enterprise",
  indigenous: "minority business enterprise",
  mena: "minority business enterprise",
  "women-owned": "women-owned small business",
  // "LGBT business" matched no award record at all; "LGBTQ" appears in HHS and
  // Commerce descriptions of funded work.
  "lgbtq-owned": "LGBTQ",
  "veteran-owned": "veteran-owned small business",
  "military-spouse": "military spouse",
  "disability-owned": "disability employment",
  "immigrant-owned": "refugee employment",
  rural: "rural small business",
  "low-income": "community development",
  "student-founder": "youth entrepreneurship",
  "justice-impacted": "reentry",
  mining: "mine safety",
  utilities: "water infrastructure",
  wholesale: "food distribution",
  retail: "small business",
  transportation: "transit",
  media: "public broadcasting",
  finance: "community development financial institution",
  "real-estate": "real estate",
  "professional-services": "technical assistance",
  "management-company": "small business investment",
  "business-support": "small business development center",
  education: "educational opportunity",
  hospitality: "tourism",
  "personal-services": "small business",
  "main-street": "small business",
  nonprofit: "capacity building",
  civic: "community development",
});

/** The phrase that finds real grantmaking foundations in the IRS index. */
const FOUNDATION_PHRASES = Object.freeze({
  "black-owned": "black business",
  "african-diaspora": "African immigrant",
  "hispanic-owned": "Latino",
  "asian-owned": "Asian American",
  "pacific-islander": "Pacific Islander",
  indigenous: "Native American",
  mena: "Arab American",
  "women-owned": "women",
  "lgbtq-owned": "LGBT",
  "veteran-owned": "veteran",
  "military-spouse": "military family",
  "disability-owned": "disability",
  "immigrant-owned": "immigrant",
  rural: "rural",
  "low-income": "community development",
  "student-founder": "youth",
  "justice-impacted": "reentry",
  mining: "mining communities",
  utilities: "water",
  wholesale: "wholesale",
  retail: "retail",
  transportation: "transportation",
  media: "media arts",
  finance: "financial literacy",
  "real-estate": "community development",
  "professional-services": "small business",
  "management-company": "entrepreneurship",
  "business-support": "capacity building",
  education: "education",
  hospitality: "hospitality",
  "personal-services": "small business",
  "main-street": "community development",
  nonprofit: "nonprofit",
  civic: "civic engagement",
});

const SITUATION_SEEDS = [
  // --- Applicant situations (gated) -----------------------------------------
  {
    key: "black-owned",
    label: "Black and African American founders",
    keywords: ["Black-owned small business", "African American entrepreneur"],
    search: "Black owned small business grant application",
    tag: "minority_owned",
  },
  {
    key: "african-diaspora",
    label: "African diaspora founders",
    keywords: ["African diaspora business", "African immigrant entrepreneur"],
    search: "African diaspora entrepreneur grant application",
    tag: "african_diaspora",
  },
  {
    key: "hispanic-owned",
    label: "Hispanic and Latino founders",
    keywords: ["Hispanic-owned business", "Latino entrepreneur"],
    search: "Latino owned small business grant application",
    tag: "hispanic_owned",
  },
  {
    key: "asian-owned",
    label: "Asian American founders",
    keywords: ["Asian American owned business", "Asian entrepreneur"],
    search: "Asian American small business grant application",
    tag: "asian_owned",
  },
  {
    key: "pacific-islander",
    label: "Pacific Islander founders",
    keywords: ["Native Hawaiian business", "Pacific Islander entrepreneur"],
    search: "Pacific Islander business grant application",
    tag: "pacific_islander_owned",
  },
  {
    key: "indigenous",
    label: "Native American and Indigenous founders",
    keywords: ["Native American business", "tribal entrepreneur"],
    search: "Native American business grant application",
    tag: "indigenous_owned",
  },
  {
    key: "mena",
    label: "Middle Eastern and North African founders",
    keywords: ["Middle Eastern owned business", "MENA entrepreneur"],
    search: "Middle Eastern North African business grant application",
    tag: "mena_owned",
  },
  {
    key: "women-owned",
    label: "Women-owned businesses",
    keywords: ["women-owned small business", "women entrepreneur"],
    search: "women owned small business grant application",
    tag: "women_owned",
  },
  {
    key: "lgbtq-owned",
    label: "LGBTQ+ founders",
    keywords: ["LGBTQ owned business", "LGBT entrepreneur"],
    search: "LGBTQ business grant application",
    tag: "lgbtq",
  },
  {
    key: "veteran-owned",
    label: "Veteran-owned businesses",
    keywords: ["veteran-owned small business", "service-disabled veteran"],
    search: "veteran owned small business grant application",
    tag: "veteran_owned",
  },
  {
    key: "military-spouse",
    label: "Military spouse founders",
    keywords: ["military spouse business", "military spouse entrepreneur"],
    search: "military spouse business grant application",
    tag: "military_spouse_owned",
  },
  {
    key: "disability-owned",
    label: "Businesses owned by people with disabilities",
    keywords: ["disability-owned business", "disabled entrepreneur"],
    search: "disability owned business grant application",
    tag: "disability_owned",
  },
  {
    key: "immigrant-owned",
    label: "Immigrant and refugee founders",
    keywords: ["immigrant entrepreneur", "refugee entrepreneur"],
    search: "immigrant refugee entrepreneur grant application",
    tag: "immigrant_owned",
  },
  {
    key: "rural",
    label: "Rural businesses",
    keywords: ["rural small business", "rural entrepreneurship"],
    search: "rural small business grant application",
    tag: "rural",
  },
  {
    key: "low-income",
    label: "Low-income and HUBZone founders",
    keywords: ["HUBZone small business", "low income entrepreneur"],
    search: "HUBZone low income entrepreneur grant application",
    tag: "hubzone_or_low_income",
  },
  {
    key: "student-founder",
    label: "Student and young founders",
    keywords: ["student entrepreneur", "youth entrepreneurship"],
    search: "student founder business grant application",
    tag: "student_founder",
  },
  {
    key: "justice-impacted",
    label: "Reentry and second-chance founders",
    keywords: ["formerly incarcerated entrepreneur", "reentry business"],
    search: "formerly incarcerated entrepreneur grant application",
    tag: "justice_impacted",
  },
  // --- Work situations (open to any applicant) -------------------------------
  {
    key: "youth",
    label: "Young and opportunity youth",
    keywords: ["opportunity youth", "youth workforce"],
    search: "opportunity youth program grant application",
    tag: null,
  },
  {
    key: "recovery",
    label: "Recovery and substance-use workforce",
    keywords: ["recovery workforce", "substance use disorder employment"],
    search: "recovery workforce grant application",
    tag: null,
  },
  {
    key: "reentry",
    label: "Reentry and second-chance work",
    keywords: ["reentry", "formerly incarcerated"],
    search: "reentry program grant application",
    tag: null,
  },
  {
    key: "agriculture",
    label: "Farming and food producers",
    keywords: ["beginning farmer", "local food producer"],
    search: "beginning farmer grant application",
    searchScope: "any",
    tag: null,
  },
  {
    key: "food-security",
    label: "Food access and nutrition",
    keywords: ["food security", "healthy food access"],
    search: "food access nutrition grant application",
    tag: null,
  },
  {
    key: "childcare",
    label: "Child care businesses",
    keywords: ["child care small business", "child care provider"],
    search: "child care provider grant application",
    searchScope: "any",
    tag: null,
  },
  {
    key: "manufacturing",
    label: "Small manufacturers",
    keywords: ["small manufacturer", "advanced manufacturing"],
    search: "small manufacturer grant application",
    tag: null,
  },
  {
    key: "construction",
    label: "Construction and trades",
    keywords: ["construction small business", "skilled trades"],
    search: "construction trades small business grant application",
    tag: null,
  },
  {
    key: "arts",
    label: "Arts, media and creative businesses",
    keywords: ["arts organization", "creative entrepreneur"],
    search: "arts creative business grant application",
    searchScope: "any",
    tag: null,
  },
  {
    key: "clean-energy",
    label: "Clean energy and climate",
    keywords: ["clean energy small business", "climate resilience"],
    search: "clean energy small business grant application",
    tag: null,
  },
  {
    key: "housing",
    label: "Housing and community development",
    keywords: ["affordable housing", "community development"],
    search: "community development housing grant application",
    tag: null,
  },
  {
    key: "health",
    label: "Health and behavioral health",
    keywords: ["community health", "behavioral health provider"],
    search: "community health behavioral health grant application",
    tag: null,
  },
  {
    key: "workforce",
    label: "Workforce and job training",
    keywords: ["workforce development", "job training program"],
    search: "workforce development job training grant application",
    tag: null,
  },
  {
    key: "technology",
    label: "Software, data and technology",
    keywords: ["software small business", "technology startup"],
    search: "software technology small business grant application",
    tag: null,
  },
  // --- Work situations for the remaining NAICS sectors ---------------------
  {
    key: "mining",
    label: "Mining, quarrying and extraction",
    keywords: ["mining small business", "mine safety"],
    search: "mining small business grant application",
    tag: null,
  },
  {
    key: "utilities",
    label: "Utilities and water systems",
    keywords: ["water utility", "rural water system"],
    search: "water utility small business grant application",
    tag: null,
  },
  {
    key: "wholesale",
    label: "Wholesale and distribution",
    keywords: ["food distribution", "wholesale supplier"],
    search: "wholesale distribution small business grant application",
    tag: null,
  },
  {
    key: "retail",
    label: "Retail shops and online stores",
    keywords: ["retail small business", "storefront"],
    search: "retail shop small business grant application",
    tag: null,
  },
  {
    key: "transportation",
    label: "Trucking, delivery and logistics",
    keywords: ["trucking small business", "freight carrier"],
    search: "trucking transportation small business grant application",
    tag: null,
  },
  {
    key: "media",
    label: "Media, publishing and broadcasting",
    keywords: ["local news organization", "media arts"],
    search: "media publishing small business grant application",
    tag: null,
  },
  {
    key: "finance",
    label: "Finance, insurance and bookkeeping",
    keywords: ["community development financial institution", "financial literacy program"],
    search: "financial literacy small business grant application",
    tag: null,
  },
  {
    key: "real-estate",
    label: "Real estate, rental and property",
    keywords: ["real estate developer", "property management"],
    search: "real estate small business grant application",
    tag: null,
  },
  {
    key: "professional-services",
    label: "Professional and technical services",
    keywords: ["technical assistance provider", "professional services firm"],
    search: "professional services small business grant application",
    tag: null,
  },
  {
    key: "management-company",
    label: "Holding and management companies",
    keywords: ["small business investment company", "holding company"],
    search: "small business investment grant application",
    tag: null,
  },
  {
    key: "business-support",
    label: "Administrative, staffing and cleaning services",
    keywords: ["small business development center", "janitorial service"],
    search: "business support services small business grant application",
    tag: null,
  },
  {
    key: "education",
    label: "Schools, tutoring and training",
    keywords: ["educational services", "tutoring program"],
    search: "education tutoring small business grant application",
    tag: null,
  },
  {
    key: "hospitality",
    label: "Restaurants, hotels and tourism",
    keywords: ["restaurant small business", "tourism business"],
    search: "restaurant hospitality small business grant application",
    tag: null,
  },
  {
    key: "personal-services",
    label: "Repair, salons, car washes and personal services",
    keywords: ["car wash", "laundromat", "barber shop", "beauty salon"],
    search: "car wash laundromat salon barber shop small business grant application",
    tag: null,
  },
  {
    // A bakery, caterer or cookie maker is a food manufacturer to a funder, and
    // the money is usually equipment, kitchen or food-business specific rather
    // than a generic "small business" search.
    key: "food-business",
    label: "Bakeries, catering and food producers",
    keywords: ["bakery", "catering business", "cookie company", "food producer"],
    // Scoped to .org on purpose: the open search returned a bakery's own
    // homepage (franzbakery.com) as if it were a program. Food-focused
    // foundations and community foundations publish on .org.
    search: "food business grant program application commercial kitchen equipment",
    tag: null,
  },
  {
    // The money a bakery, salon, shop or trade actually wins: a city facade or
    // equipment microgrant, or a CDFI grant program. Both are published on .gov
    // and .org hostnames, so this search is not scoped to one of them.
    key: "main-street",
    label: "Storefront, equipment and neighbourhood microgrants",
    keywords: [
      "facade improvement grant",
      "small business equipment microgrant",
      "storefront improvement grant",
      "community development financial institution grant",
    ],
    search: "facade improvement equipment microgrant small business application",
    searchScope: "any",
    tag: null,
  },
  {
    key: "local-government",
    label: "City and county small business programs",
    keywords: [
      "site:cityofmadison.com OR site:baltimoredevelopment.com OR site:minneapolismn.gov OR site:nnva.gov small business grant",
      "city county small business grant site:gov",
      "city small business grant program site:gov",
      "county small business grant program site:gov",
      "city facade improvement grant site:gov",
    ],
    search:
      "site:cityofmadison.com OR site:baltimoredevelopment.com OR site:minneapolismn.gov OR site:nnva.gov small business grant",
    searchScope: "any",
    tag: null,
  },
  {
    key: "company-grants",
    label: "Company and corporate grants",
    // Generic "company grant" queries return listicles. Search the company
    // program pages themselves, then let the page check decide if one is open.
    keywords: [
      "site:fedex.com OR site:comcast.com OR site:verizon.com OR site:ambergrantsforwomen.com OR site:chase.com OR site:bankofamerica.com OR site:usbank.com OR site:wellsfargo.com OR site:truist.com OR site:att.com OR site:staples.com small business grant",
      "company small business grant program apply now",
    ],
    search:
      "site:fedex.com OR site:comcast.com OR site:verizon.com OR site:ambergrantsforwomen.com OR site:chase.com OR site:bankofamerica.com OR site:usbank.com OR site:wellsfargo.com OR site:truist.com OR site:att.com OR site:staples.com small business grant",
    searchScope: "any",
    tag: null,
  },
  {
    key: "nonprofit",
    label: "Nonprofits and membership organizations",
    keywords: ["nonprofit capacity building", "community organization"],
    search: "nonprofit capacity building grant application",
    tag: null,
  },
  {
    key: "civic",
    label: "Public agencies and civic organizations",
    keywords: ["municipal program", "civic engagement"],
    search: "municipal civic community grant application",
    tag: null,
  },
];

export const SITUATIONS = Object.freeze(
  SITUATION_SEEDS.map((situation) =>
    Object.freeze({
      ...situation,
      awardKeyword: FEDERAL_PHRASES[situation.key] ?? situation.keywords[0],
      foundationKeyword: FOUNDATION_PHRASES[situation.key] ?? situation.keywords[0],
    }),
  ),
);

export const TAG_KEYS = Object.freeze(
  SITUATIONS.map((situation) => situation.tag).filter((tag) => Boolean(tag)),
);

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

/** Three fiscal years of awards: long enough to see a pattern, short enough to stay current. */
export function defaultPeriod(now = new Date()) {
  const end = new Date(now);
  const start = new Date(now);
  start.setUTCFullYear(start.getUTCFullYear() - 3);
  return { startDate: isoDate(start), endDate: isoDate(end) };
}

function finiteAmount(value) {
  const amount = typeof value === "string" ? Number(value.replace(/[$,]/gu, "")) : value;
  return typeof amount === "number" && Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function cleanText(value, max = 160) {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "";
}

function slug(value, max = 60) {
  return cleanText(value, 200)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, max);
}

function usd(value) {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

/**
 * Readable text from markup. Script, style and comment bodies go first: their
 * contents are code, and a page's tracking snippet contains words like "apply"
 * that would otherwise pass the application-route check and be quoted back to an
 * applicant as the grant summary.
 */
function decodeEntities(value) {
  return String(value ?? "")
    .replace(/<!--[\s\S]*?-->/gu, " ")
    .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, " ")
    .replace(/<(script|style|noscript|template)\b[^>]*\/>/giu, " ")
    .replace(/<[^>]+>/gu, " ")
    .replace(/&amp;/gu, "&")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&#0?39;|&apos;/gu, "'")
    .replace(/&#x([0-9a-f]+);/giu, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&nbsp;/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// 1. Federal award history (USAspending)
// ---------------------------------------------------------------------------

export function usaspendingRequest(situation, period = defaultPeriod()) {
  // Federal award descriptions rarely say "Black-owned" or "Hispanic-owned"; a
  // situation can name the phrase the award record actually uses instead.
  const keyword = String(situation?.awardKeyword ?? situation?.keywords?.[0] ?? "").trim();
  return {
    url: USASPENDING_SEARCH,
    body: {
      filters: {
        keywords: keyword ? [keyword] : [],
        award_type_codes: [...GRANT_AWARD_TYPES],
        time_period: [{ start_date: period.startDate, end_date: period.endDate }],
      },
      fields: ["Award ID", "Award Amount", "Recipient Name", "Awarding Agency", "Start Date"],
      page: 1,
      limit: 50,
      sort: "Award Amount",
      order: "desc",
    },
  };
}

/**
 * Group the award page by awarding agency. Agencies are the funders an applicant
 * can actually approach, and the grouping keeps one strong funder from arriving
 * as forty separate rows.
 */
export function parseAwardLeads(payload, limit = 4) {
  const results = Array.isArray(payload?.results) ? payload.results : [];
  const byAgency = new Map();

  for (const record of results) {
    if (!record || typeof record !== "object") continue;
    const agency = cleanText(record["Awarding Agency"], 120);
    if (!agency) continue;
    const amount = finiteAmount(record["Award Amount"]);
    const recipient = cleanText(record["Recipient Name"], 120);
    const awardId = cleanText(record["Award ID"], 80);
    const start = cleanText(record["Start Date"], 20);
    const entry = byAgency.get(agency) ?? {
      agency,
      agencySlug: slug(agency),
      awardCount: 0,
      totalAwarded: 0,
      recipients: new Set(),
      awardIds: new Set(),
      latestAwardDate: null,
    };
    entry.awardCount += 1;
    entry.totalAwarded += amount;
    if (recipient) entry.recipients.add(recipient);
    if (awardId) entry.awardIds.add(awardId);
    if (
      /^\d{4}-\d{2}-\d{2}$/u.test(start) &&
      (!entry.latestAwardDate || start > entry.latestAwardDate)
    ) {
      entry.latestAwardDate = start;
    }
    byAgency.set(agency, entry);
  }

  return [...byAgency.values()]
    .filter((entry) => entry.awardCount > 0)
    .sort((a, b) => b.totalAwarded - a.totalAwarded || b.awardCount - a.awardCount)
    .slice(0, Math.max(0, limit))
    .map((entry) => ({
      agency: entry.agency,
      agencySlug: entry.agencySlug,
      awardCount: entry.awardCount,
      totalAwarded: Math.round(entry.totalAwarded),
      sampleRecipients: [...entry.recipients].slice(0, 2),
      latestAwardDate: entry.latestAwardDate,
      awardIds: [...entry.awardIds].slice(0, 3),
    }));
}

export function buildDiscoveredRows({ situation, payload, nowIso, limit = 6 }) {
  if (!situation?.key) return [];
  return parseAwardLeads(payload, limit).map((lead) =>
    awardLeadToSiteGrant(lead, situation, nowIso),
  );
}

export function awardLeadToSiteGrant(lead, situation, nowIso) {
  const tag = situation?.tag ?? null;
  const keyword = String(situation?.keywords?.[0] ?? "").trim();
  const slugPart = lead.agencySlug || slug(lead.agency) || "funder";
  const periodEnd = lead.latestAwardDate ? lead.latestAwardDate.slice(0, 4) : "";
  const awardWord = lead.awardCount === 1 ? "award" : "awards";
  const recipientNote = lead.sampleRecipients.length
    ? ` Recipients include ${lead.sampleRecipients.join(" and ")}.`
    : "";
  const agencyPage = lead.agencySlug ? `${USASPENDING_AGENCY}${lead.agencySlug}` : "";

  return rowFor({
    id: `discovered-${situation.key}-${slugPart}`,
    situation,
    title: `${situation.label}: ${lead.agency} award record`,
    funder: lead.agency,
    url: agencyPage,
    summary:
      `Public USAspending award record: ${lead.awardCount} federal ${awardWord} totaling ` +
      `${usd(lead.totalAwarded)} for work matching “${keyword}”${periodEnd ? `, most recently in ${periodEnd}` : ""}.` +
      `${recipientNote} These are closed awards, not an open application — they show which funder pays for this work.` +
      " Confirm current opportunities and eligibility with the funder before applying.",
    prerequisites: [
      "Derived from closed federal awards, not a current notice",
      `Confirm whether ${lead.agency} has an open cycle for this work`,
    ],
    funderType: "government",
    source: SOURCE_SYSTEMS.awards,
    externalId: `${situation.key}:${slugPart}`,
    nowIso,
    // A federal department's award record is money it spent across the country.
    scope: {
      restriction: "national",
      states: [],
      scope: { level: "national", allowedStates: [] },
      basis: "federal award record",
    },
  });
}

// ---------------------------------------------------------------------------
// 2. Private foundations (ProPublica / IRS 990 index)
// ---------------------------------------------------------------------------

/** IRS foundation codes that mean the filer is a private grantmaking foundation. */
const PRIVATE_FOUNDATION_CODES = new Set([2, 3, 4]);

export function propublicaSearchUrl(situation) {
  const keyword = String(situation?.foundationKeyword ?? situation?.keywords?.[0] ?? "").trim();
  const query = encodeURIComponent(`${keyword} foundation`);
  return `${PROPUBLICA_API}/search.json?q=${query}`;
}

/**
 * The search endpoint does not carry the foundation code, so only names that look
 * like a grantmaker are worth a second request. This is a prefilter, never proof.
 */
export function foundationNameCandidate(organization) {
  const name = cleanText(organization?.name, 160);
  if (!name) return false;
  if (!/\b(foundation|fund|trust|charitable|giving|endowment)\b/iu.test(name)) return false;
  return Boolean(organization?.ein);
}

/** A verified grantmaker: the IRS code says private foundation, or it filed a 990-PF. */
export function isGrantmakingFoundation(payload) {
  const organization = payload?.organization ?? payload;
  const code = Number(organization?.foundation_code ?? organization?.foundation_status_code);
  if (PRIVATE_FOUNDATION_CODES.has(code)) return true;
  const filings = Array.isArray(payload?.filings_with_data) ? payload.filings_with_data : [];
  return filings.some((filing) => Number(filing?.formtype) === 2);
}

export function parseFoundationLead(payload) {
  const organization = payload?.organization ?? payload;
  const ein = cleanText(String(organization?.ein ?? ""), 20);
  const name = cleanText(organization?.name, 160);
  if (!ein || !name) return null;
  const city = cleanText(organization?.city, 80);
  const state = cleanText(organization?.state, 2).toUpperCase();
  const location = [city, state].filter(Boolean).join(", ");
  const year = Number(organization?.tax_period?.slice?.(0, 4));
  return {
    ein,
    name,
    location,
    latestYear: Number.isFinite(year) && year > 1900 ? year : null,
    filingType:
      Number(organization?.foundation_code) === 2
        ? "Private foundation (990-PF)"
        : "IRS-filing grantmaker",
    url: `${PROPUBLICA_ORG}${ein.replace(/-/gu, "")}`,
    totalAssets: finiteAmount(organization?.asset_amount),
  };
}

export function foundationLeadToSiteGrant(lead, situation, nowIso) {
  if (!lead?.ein || !lead?.url?.startsWith("https://")) return null;
  const assets = lead.totalAssets > 0 ? ` Reported assets of about ${usd(lead.totalAssets)}.` : "";
  return rowFor({
    id: `foundation-${situation.key}-${lead.ein}`,
    situation,
    title: `${situation.label}: ${lead.name}`,
    funder: lead.name,
    url: lead.url,
    summary:
      `Private grantmaking foundation${lead.location ? ` in ${lead.location}` : ""}, matched by name to ` +
      `“${situation.keywords[0]}”.${assets} Its IRS filing is a historical tax return, not an open application; ` +
      "check the foundation's own site for whether it accepts unsolicited proposals.",
    prerequisites: [
      "IRS 990 filing, not a current notice",
      "Confirm the foundation accepts unsolicited proposals",
    ],
    funderType: "private_foundation",
    source: SOURCE_SYSTEMS.foundations,
    externalId: `${situation.key}:${lead.ein}`,
    nowIso,
    // A 990 lists where the foundation files, not where it gives. Left unstated.
    scope: {
      restriction: null,
      states: [],
      scope: { level: "national", allowedStates: [] },
      basis: "a filing address is not an eligibility rule; the foundation states no geography",
    },
  });
}

// ---------------------------------------------------------------------------
// 3. Live program pages (keyless web search, fetched and checked)
// ---------------------------------------------------------------------------

/**
 * Application platforms a funder links to instead of hosting its own form. One of
 * these is an application route; a page full of other people's programs is not.
 * Grants.gov is deliberately absent: federal notices are ingested separately, so a
 * page pointing there would only duplicate them.
 */
const SUBMISSION_PORTALS = [
  "submittable.com",
  "fluxx.io",
  "smartygrants.com",
  "grantinterface.com",
  "foundant.com",
  "formstack.com",
  "jotform.com",
  "typeform.com",
  "wizehive.com",
  "opengov.com",
];

function isSubmissionPortal(domain) {
  return SUBMISSION_PORTALS.some((portal) => domain === portal || domain.endsWith(`.${portal}`));
}

/** Result domains that are never a funder's own program page. */
const NOISE_DOMAINS = [
  "duckduckgo.com",
  "google.com",
  "bing.com",
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "youtube.com",
  "tiktok.com",
  "pinterest.com",
  "reddit.com",
  "wikipedia.org",
  "amazon.com",
  "indeed.com",
  "glassdoor.com",
  "ziprecruiter.com",
  "grants.gov",
  "sam.gov",
  "usaspending.gov",
  "propublica.org",
  "grantwatch.com",
  "instrumentl.com",
  "usgrants.org",
  "grantwatch.org",
  "grantstation.com",
  "fundsforngos.org",
  "grantconnect.com",
  "candid.org",
  "guidestar.org",
  "nav.com",
  "godaddy.com",
  "grantors.org",
  "thegrantportal.com",
  "grantdb.org",
  "grantfinder.io",
  "freshgrants.com",
  "grantexec.com",
  "stategrantsguide.com",
  "grantcompass.co",
  "forbes.com",
  "entrepreneur.com",
  "inc.com",
  "nerdwallet.com",
  "bankrate.com",
  "businessnewsdaily.com",
  "usnews.com",
  "lendingtree.com",
  "fundera.com",
  "legalzoom.com",
  "nolo.com",
];

const APPLY_SIGNALS =
  /\b(?:apply(?:ing)?|apply now|apply online|start your application|submit your application|applications? (?:are )?(?:open|now open|accepted|being accepted)|grant application|funding opportunity|request for proposals|\brfp\b|\brfa\b|how to apply)\b/iu;
const CLOSED_SIGNALS =
  /\b(?:applications? (?:are |is )?(?:currently |now )?closed|applications? closed|no longer accepting|closed for (?:this|the) (?:cycle|year)|deadline has passed|not currently accepting|grants? (?:are |is )?closed at this time|next (?:application )?cycle opens soon|application (?:cycle|period|window) (?:is |has )?closed)\b/iu;
const GRANT_SIGNALS = /\b(grant|grants|funding|award)\b/iu;
const MIN_PAGE_TEXT = 400;
/** A page that charges to apply is not free money, whatever else it says. */
const APPLICATION_FEE_SIGNAL =
  /\b(?:application|entry|submission)\s+fee\b|\$\s?\d{1,4}\s+(?:application|entry|submission)\s+fee|\bfee\s+(?:is|of)\s+\$?\d/iu;
const NO_FEE_SIGNAL =
  /\b(?:no|without|free of)\s+(?:an?\s+)?(?:application|entry|submission)\s+fee\b|\bno fee\b|\bfree to apply\b/iu;
/** Navigation and cookie text is not a quote from the program. */
const NAVIGATION_SIGNAL =
  /\b(?:toggle navigation|skip to main content|sign in|search government|about us|free grant tips|past recipients|faqs|apply now)\b/iu;

/** Decode DuckDuckGo Lite result links, keep distinct pages, drop noise. */
function registrableDomain(host) {
  const parts = String(host ?? "")
    .toLowerCase()
    .split(".");
  return parts.slice(-2).join(".");
}

/**
 * A funder's own program page offers the application route on its own domain. An
 * article about grants links out to other people's programs instead, which is the
 * cheapest reliable way to tell the two apart.
 */
export function applicationRouteSummary(html, url) {
  const raw = String(html ?? "");
  const host = (() => {
    try {
      return new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
    } catch {
      return "";
    }
  })();
  if (!host) return { own: false, distinctDomains: 0 };
  const domain = registrableDomain(host);
  const routes = [];
  const domains = new Set();
  let own = false;
  const anchor = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,160}?)<\/a>/giu;
  let match;
  while ((match = anchor.exec(raw)) !== null)
    routes.push({ href: match[1], text: decodeEntities(match[2]) });
  const form = /<form\b[^>]*action=["']([^"']+)["']/giu;
  while ((match = form.exec(raw)) !== null) routes.push({ href: match[1], text: "form" });
  for (const route of routes) {
    const target = `${route.href} ${route.text}`;
    if (
      !/\b(?:apply|application|apply-now|start[- ]?(?:your|an)[- ]?application|submit)\b/iu.test(
        target,
      )
    ) {
      continue;
    }
    let resolved;
    try {
      resolved = new URL(route.href, url);
    } catch {
      continue;
    }
    if (resolved.protocol !== "https:") continue;
    const targetHost = resolved.hostname.toLowerCase().replace(/^www\./u, "");
    const targetDomain = registrableDomain(targetHost);
    domains.add(targetDomain);
    if (targetDomain === domain) own = true;
  }
  const portal = domains.size === 1 && isSubmissionPortal([...domains][0] ?? "");
  return { own, portal, distinctDomains: domains.size };
}

export function hasOwnApplicationRoute(html, url) {
  return applicationRouteSummary(html, url).own;
}

/**
 * The query that reaches funders rather than articles about funders. Scoping to
 * .org keeps out content farms, while the apply language keeps out mission pages
 * that never take an application.
 */
export function webSearchUrl(situation) {
  const phrase = String(situation?.keywords?.[0] ?? situation?.key ?? "grant").replace(
    /\s+/gu,
    " ",
  );
  // City facade and equipment microgrants live on .gov and .us hostnames, not on
  // the .org foundation sites, so a situation can widen or drop the scope.
  const scope = situation?.searchScope === "any" ? "" : ` site:${situation?.searchScope ?? ".org"}`;
  return `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(`${phrase} grant apply${scope}`)}`;
}

/** True for hosts that host articles, marketplaces or indexes rather than funders. */
export function isNoiseSearchHost(host) {
  const value = String(host ?? "")
    .toLowerCase()
    .replace(/^www\./u, "");
  if (!value) return true;
  return NOISE_DOMAINS.some((noise) => value === noise || value.endsWith(`.${noise}`));
}

/** True for a URL that lives under an article path rather than a program page. */
export function isArticleUrl(url) {
  return isArticlePath(url);
}

export function parseSearchLinks(html, limit = 10) {
  const links = [];
  const seen = new Set();
  const pattern = /uddg=([^"&]+)/gu;
  let match;
  while ((match = pattern.exec(String(html ?? ""))) !== null) {
    let href;
    try {
      href = decodeURIComponent(match[1]);
    } catch {
      continue;
    }
    if (!/^https:\/\//u.test(href)) continue;
    let host;
    try {
      host = new URL(href).hostname.toLowerCase().replace(/^www\./u, "");
    } catch {
      continue;
    }
    if (isNoiseSearchHost(host)) continue;
    if (isArticleUrl(href)) continue;
    if (isJunkProgramPage(href)) continue;
    const key = href.replace(/[?#].*$/u, "").replace(/\/+$/u, "");
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ url: key, host });
    if (links.length >= limit) break;
  }
  return links;
}

/** The funder's name as the page presents it, falling back to the domain. */
export function funderNameFromPage(html, host) {
  const raw = String(html ?? "");
  const text = decodeEntities(raw);
  const cleanHost = String(host ?? "")
    .toLowerCase()
    .replace(/^www\./u, "");
  // A city page names itself in the body ("The City of Newburgh supports...").
  const city = /\bCity of ([A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*){0,3})\b/u.exec(text);
  if (city) {
    // City templates often put a skip link in the same line: "City of
    // Minneapolis Skip Navigation Skip, MN". Keep only the city name.
    const cityName = city[1].replace(/\s+Skip\b.*$/iu, "").trim();
    const municipal = MUNICIPAL_HOST_SCOPE[cleanHost];
    return cleanText(`City of ${cityName}${municipal?.state ? `, ${municipal.state}` : ""}`, 120);
  }
  // A footer copyright names the brand when the site title is a long keyword list.
  const copyright = /(?:©|&copy;|copyright)\s*\d{4}\s*([A-Z][A-Za-z0-9&.' -]{2,60})/iu.exec(text);
  if (copyright?.[1]) {
    return cleanText(copyright[1].replace(/\s+all rights reserved.*$/iu, ""), 120);
  }
  const siteName = /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/iu.exec(
    raw,
  );
  if (siteName?.[1] && siteName[1].length <= 60 && !/[|–—-].*[|–—-]/u.test(siteName[1])) {
    return cleanText(siteName[1], 120);
  }
  const root = cleanHost.split(".").slice(0, -1).join(".");
  return cleanText(root.replace(/[-_]+/gu, " "), 120) || cleanHost;
}

export function programTitleFromPage(html) {
  const heading = /<h1[^>]*>([\s\S]*?)<\/h1>/iu.exec(String(html ?? ""));
  const title = /<title[^>]*>([\s\S]*?)<\/title>/iu.exec(String(html ?? ""));
  const raw = decodeEntities(heading?.[1] ?? title?.[1] ?? "");
  return raw
    .replace(/\s+[|–—-]\s+[^|–—-]{2,40}$/u, "")
    .trim()
    .slice(0, 140);
}

/**
 * Decide whether a fetched page is a funder's own program page an applicant could
 * act on. It is deliberately strict: a page has to be substantial, talk about
 * funding, show an application route, and not have closed. All a page can prove
 * is what it said when it was fetched, so the caller records the check date.
 */
/**
 * Quote a sentence that is actually about applying for the money. The first
 * "apply" on a city page is usually site navigation ("Apply for a permit") or a
 * cookie banner, and quoting that reads as nonsense on a grant card.
 */
function bestQuoteSnippet(text) {
  const sentences = String(text ?? "")
    .split(/(?<=[.!?])\s+/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 40 && sentence.length <= 300)
    .filter((sentence) => !NAVIGATION_SIGNAL.test(sentence));
  const withGrant = sentences.filter((sentence) => GRANT_SIGNALS.test(sentence));
  const withApply = withGrant.find((sentence) => APPLY_SIGNALS.test(sentence));
  if (withApply) return withApply;
  const withEligibility = withGrant.find((sentence) =>
    /\b(?:eligible|eligibility|for[\s-]?profit|nonprofit|women|woman|business|small business)\b/iu.test(
      sentence,
    ),
  );
  return withEligibility ?? withGrant[0] ?? "";
}

function preRouteProgramProblem({ text, title, url, nowIso }) {
  if (isJunkProgramPage(url, title)) {
    return "privacy policy, sign-in, help, certification or article page, not a program";
  }
  if (isArticleUrl(url)) return "article path, not a program page";
  if (text.length < MIN_PAGE_TEXT) return "page too small to judge";
  if (!GRANT_SIGNALS.test(text)) return "no funding language";
  if (!APPLY_SIGNALS.test(text)) return "no application route";
  if (CLOSED_SIGNALS.test(text)) return "page says applications are closed";
  const past = pastDeadlineFromPage(text, nowIso);
  if (past) return `deadline has passed (${past})`;
  if (/\btop\s+\d{1,3}\s+grants\b|\blist of grants\b|\bbest grants of\b/iu.test(text)) {
    return "listicle, not a program page";
  }
  // A fund page that lists several sub-programs is not one program. The
  // amounts and eligibility on the page belong to different programs.
  if (
    /\bthe fund includes\b|\bbusiness support programs\b|\bcoming soon\b|\bmultiple programs\b|\b(?:two|three|four|five|several|multiple)\s+grants?\b|\beach\s+grant\b[^.!?\n]{0,60}\brequirements\b/iu.test(
      text,
    )
  ) {
    return "program hub, not one program";
  }
  if (title.length < 4) return "no usable title";
  return null;
}

function snippetProblem(text, title) {
  if (!isNonDilutiveTitle(title) || !isNonDilutiveText(text.slice(0, 4000))) {
    return "reads as a loan, equity or royalty program";
  }
  if (!bestQuoteSnippet(text)) return "no quote sentence on the page";
  return null;
}

/** A page URL whose own path is an application form or submission route. */
function isApplicationPath(url) {
  try {
    const path = decodeURIComponent(new URL(String(url ?? "")).pathname);
    return /\b(?:apply|application|applications|formcenter|submit|submission)\b/iu.test(path);
  } catch {
    return false;
  }
}

export function verifyProgramPage(html, url = "", nowIso = new Date().toISOString()) {
  const raw = String(html ?? "");
  const title = programTitleFromPage(raw);
  const text = decodeEntities(raw);
  const problem = preRouteProgramProblem({ text, title, url, nowIso });
  if (problem) return { ok: false, reason: problem };
  const routes = applicationRouteSummary(raw, url);
  if (!routes.own && !routes.portal && isApplicationPath(url)) routes.own = true;
  if (!routes.own && !routes.portal) {
    return { ok: false, reason: "no application route on the funder's own domain" };
  }
  // A directory of other people's grants links out to many application domains.
  // One funder plus one submission portal is the most a single program uses.
  if (routes.distinctDomains > 2) {
    return { ok: false, reason: "directory of other funders' programs, not a program page" };
  }
  const problemAfterRoute = snippetProblem(text, title);
  if (problemAfterRoute) return { ok: false, reason: problemAfterRoute };
  const snippet = bestQuoteSnippet(text);
  return {
    ok: true,
    title,
    snippet,
    checkedAtText: text.slice(0, 200),
    routeOwn: routes.own,
    routePortal: routes.portal,
  };
}

/**
 * Application-route evidence inside page text returned by a search reader.
 * The reader keeps full URLs, so a link to an application form on the funder's
 * own domain, or beside apply wording to one submission portal, is real
 * evidence rather than a guess from an "apply" word in navigation.
 */
function textRouteSummary(text, url) {
  const body = String(text ?? "");
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
  } catch {
    host = "";
  }
  const pageDomain = registrableDomain(host);
  const domains = new Set();
  let own = isApplicationPath(url);
  let portal = false;
  for (const match of body.matchAll(/https?:\/\/[^\s)\]"'<>]+/gu)) {
    const link = match[0].replace(/[.,;:]+$/u, "");
    let resolved;
    try {
      resolved = new URL(link);
    } catch {
      continue;
    }
    if (resolved.protocol !== "https:") continue;
    const domain = registrableDomain(resolved.hostname.toLowerCase());
    domains.add(domain);
    const context = body.slice(Math.max(0, match.index - 120), match.index + link.length);
    const applyContext = /\b(?:apply|application|submit|portal|start)\b/iu.test(context);
    if (domain === pageDomain && (/apply|application|submit/iu.test(resolved.pathname) || applyContext)) {
      own = true;
    }
    if (isSubmissionPortal(domain) && applyContext) portal = true;
  }
  return { own, portal, distinctDomains: domains.size };
}

/**
 * Verify a program from the page text a search reader returned, for official
 * pages that block a plain fetch or sit behind a JavaScript shell. The same
 * content rules apply as for HTML; the route is not claimed as owned because
 * the link structure is not in the text, so the row is a funder-page listing.
 */
export function verifyProgramText({ text, title = "", url = "", nowIso = new Date().toISOString() }) {
  const body = plainText(text);
  const pageTitle = programTitleFromPage(
    `<h1>${String(title ?? "").replace(/<[^>]*>/gu, " ")}</h1>`,
  );
  const problem = preRouteProgramProblem({ text: body, title: pageTitle, url, nowIso });
  if (problem) return { ok: false, reason: problem };
  // The reader text carries apply instructions even when the URL itself is not
  // an application path ("Applications are accepted...", "Apply today"). That is
  // enough route evidence for the funder's own program page; article pages were
  // already rejected above.
  const applyInstructions =
    /\b(?:apply\s+(?:today|now|online|here|by\s+mail|by\s+email|in\s+person|through|via)|applications?\s+(?:are\s+|is\s+)?(?:accepted|being\s+accepted|reviewed|open|now\s+open)|how\s+to\s+apply|submit\s+(?:your|an|the)?\s*application|start\s+(?:your|an)?\s*application|application\s+portal)\b/iu;
  const routes = textRouteSummary(body, url);
  if (!routes.own && !routes.portal && applyInstructions.test(body)) routes.own = true;
  if (!routes.own && !routes.portal) {
    return { ok: false, reason: "no application route on the funder's own domain or a submission portal" };
  }
  if (routes.distinctDomains > 2) {
    return { ok: false, reason: "directory of other funders' programs, not a program page" };
  }
  const problemAfterRoute = snippetProblem(body, pageTitle);
  if (problemAfterRoute) return { ok: false, reason: problemAfterRoute };
  const snippet = bestQuoteSnippet(body);
  return {
    ok: true,
    title: pageTitle,
    snippet,
    checkedAtText: body.slice(0, 200),
    routeOwn: routes.own,
    routePortal: routes.portal,
  };
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const PRINTED_DATE =
  "(?:[A-Za-z]+\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}\\/\\d{1,2}\\/\\d{4})";

function monthNumber(raw) {
  const value = String(raw ?? "")
    .toLowerCase()
    .replace(/\./gu, "");
  if (value === "sept") return 9;
  const index = MONTHS.findIndex(
    (month) => month === value || month.slice(0, 3) === value.slice(0, 3),
  );
  return index >= 0 ? index + 1 : 0;
}

/** A calendar date in the page's own words, as YYYY-MM-DD, or null. */
function isoFromPrintedDate(raw) {
  const value = String(raw ?? "").trim();
  let year;
  let month;
  let day;
  const named = /([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/u.exec(value);
  const numeric = /(\d{1,2})\/(\d{1,2})\/(\d{4})/u.exec(value);
  if (named) {
    month = monthNumber(named[1]);
    day = Number(named[2]);
    year = Number(named[3]);
  } else if (numeric) {
    month = Number(numeric[1]);
    day = Number(numeric[2]);
    year = Number(numeric[3]);
  } else {
    return null;
  }
  if (!month || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** A date the page labels as the end of an application window. */
function labelledClosingDate(text) {
  // "5:00 p.m. on October 16, 2026": the time's periods must not break the
  // sentence match before the date.
  const body = String(text ?? "").replace(
    /\b\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)\.?/giu,
    " ",
  );
  const patterns = [
    new RegExp(
      `\\bapplication\\s+window\\b[^.!?\\n]{0,120}?\\b(?:until|through|thru|to)\\b[^.!?\\n]{0,20}?(${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\b(?:applications?|cycle|round|window)\\b[^.!?\\n]{0,100}?\\b(?:closes?|closing|ends?)\\b[^.!?\\n]{0,30}?(${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\bapplications?\\b[^.!?\\n]{0,80}?\\b(?:open|accepted|accepting)\\b[^.!?\\n]{0,40}?\\b(?:until|through|thru|to)\\b[^.!?\\n]{0,20}?(${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\b(?:application|proposal|submission|grant)s?\\s+(?:deadline|due date|close date|closes?|are due)\\b[^.!?\\n]{0,40}?(${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\b(?:submission|application|grant|proposal)s?\\s+(?:close|closing|due|deadline)\\s*date\\b[^.!?\\n]{0,30}?(?:${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\b(?:deadline|due date|closing date)\\s*(?:is|:|-|–)?\\s*(?:[A-Z][a-z]+,\\s*)?(${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\b(?:apply|submit(?:\\s+your)?\\s+applications?|applications?)\\b[^.!?\\n]{0,40}?\\bby\\b[^.!?\\n]{0,15}?(?:[A-Z][a-z]+,\\s*)?(${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\b(?:applications?|proposals?|submissions?|packets?|grants?)\\b[^.!?\\n]{0,80}?\\b(?:are\\s+)?(?:due|close[sd]?|closing)\\b[^.!?\\n]{0,30}?(${PRINTED_DATE})`,
      "iu",
    ),
    // "completed/finished no later than <date>" is a project completion date,
    // not the application deadline.
    new RegExp(
      `(?<!completed\\s)(?<!finished\\s)(?<!completion\\s)\\bno later than\\b[^.!?\\n]{0,25}?(${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\bmust be (?:received|submitted|delivered|filed) (?:by|no later than)\\b[^.!?\\n]{0,25}?(${PRINTED_DATE})`,
      "iu",
    ),
  ];
  // "Applications are accepted July 21 - August 31, 2026" or "submitted between
  // March 1 and April 15, 2027": a dated window closes on its second date. The
  // year is often printed only once, so the second date borrows the first's.
  const rangePatterns = [
    new RegExp(
      `\\b(?:submitted|accepted|received|applications?|open)\\b[^.!?\\n]{0,60}?\\b(?:from|between|open|accepted|submitted|received)\\b[^.!?\\n]{0,25}?(?:(?:[A-Za-z]+\\.?\\s+)?\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?)\\s*(?:–|-|—|to|through|until)\\s*(${PRINTED_DATE})`,
      "iu",
    ),
    new RegExp(
      `\\b(?:applications?|round|window)\\b[^.!?\\n]{0,60}?\\b(?:accepted|open|opens?|due)\\b[^.!?\\n]{0,30}?(?:(?:[A-Za-z]+\\.?\\s+)?\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?)\\s*(?:–|-|—|to|through|until)\\s*(${PRINTED_DATE})`,
      "iu",
    ),
  ];
  for (const pattern of rangePatterns) {
    const match = pattern.exec(body);
    if (!match) continue;
    let candidate = match[1];
    // A window whose second date is "August 31" without a year takes the year
    // printed in the same sentence.
    if (!/\d{4}/u.test(candidate)) {
      const year = /\b(20\d{2})\b/u.exec(match[0]);
      if (year) candidate = `${candidate}, ${year[1]}`;
    }
    const iso = isoFromPrintedDate(candidate);
    if (iso) return iso;
  }
  // "Close Date: 6/30/2027" / "Closing Date: June 30, 2027".
  const labelledClose = new RegExp(
    `\\b(?:close|closing|due|deadline)\\s+date\\b\\s*(?::|is|-|–)?\\s*(${PRINTED_DATE})`,
    "iu",
  ).exec(body);
  if (labelledClose) {
    const iso = isoFromPrintedDate(labelledClose[1]);
    if (iso) return iso;
  }
  for (const pattern of patterns) {
    const iso = isoFromPrintedDate(pattern.exec(body)?.[1]);
    if (iso) return iso;
  }
  return null;
}

/**
 * A date the page prints as a closing date, when that date is already past. A
 * page that says "Application Packets must be delivered no later than July 28,
 * 2023" is a closed cycle even when it never uses the word "closed".
 */
export function pastDeadlineFromPage(text, nowIso = new Date().toISOString()) {
  const iso = labelledClosingDate(text);
  if (!iso) return null;
  return iso < nowIso.slice(0, 10) ? iso : null;
}

/**
 * The closing date the page itself prints, and only when it labels one. A date
 * beside "application deadline", "applications due", "closes" or the end of an
 * application window is evidence; a bare date in a news item is not, and an
 * already-passed date is not published.
 */
export function deadlineFromPage(text, nowIso = new Date().toISOString()) {
  const iso = labelledClosingDate(text);
  if (!iso) return null;
  return iso >= nowIso.slice(0, 10) ? iso : null;
}

/**
 * A dollar range the page states for the award, or nulls. The number has to sit
 * beside award language ("awards of", "up to", "maximum grant"), so a program's
 * budget total or a fundraising figure is not mistaken for the award size.
 */
export function amountFromPage(text) {
  const body = String(text ?? "");
  const numbers = (value) =>
    [...value.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d{4,7})/gu)]
      .map((match) => Number(match[1].replace(/,/gu, "")))
      .filter((amount) => Number.isFinite(amount) && amount >= 500 && amount <= 5_000_000);
  const current =
    /\b(?:current\s+grant|grant\s+amount|award\s+amount|grant\s+size|current\s+award)\b[^.!?\n]{0,20}?\$\s?([\d,]{4,12})/iu.exec(
      body,
    );
  if (current?.[1]) {
    const max = Number(current[1].replace(/,/gu, ""));
    if (max >= 500 && max <= 5_000_000) return { min: 0, max };
  }
  // The per-business award is the number a founder can use. A total program
  // allocation ("allocated up to $200,000") is not the award size.
  const perBusiness =
    /\b(?:grant awards?|awards?|grants?)\s+(?:of\s+)?up to\s+\$\s?([\d,]{4,12})/iu.exec(body);
  if (perBusiness?.[1]) {
    const max = Number(perBusiness[1].replace(/,/gu, ""));
    if (max >= 500 && max <= 5_000_000) return { min: 0, max };
  }
  // A year-end grant can be larger than the monthly award. Keep both bounds.
  const yearEnd =
    /\$\s?([\d,]{4,12})\s+and\s+the\s+\$\s?([\d,]{4,12})\s+year[- ]end\s+grant/iu.exec(body);
  if (yearEnd?.[1] && yearEnd?.[2]) {
    const min = Number(yearEnd[1].replace(/,/gu, ""));
    const max = Number(yearEnd[2].replace(/,/gu, ""));
    if (min >= 500 && max >= min && max <= 5_000_000) return { min, max };
  }
  const span =
    /(?:awards?|grants?|funding|up to|maximum|up to a maximum of)[^.!?\n]{0,30}\$\s?([\d,]{3,12})\s*(?:to|-|–|—|and)\s*\$\s?([\d,]{3,12})/iu.exec(
      body,
    );
  if (span?.[1] && span?.[2]) {
    const min = Number(span[1].replace(/,/gu, ""));
    const max = Number(span[2].replace(/,/gu, ""));
    if (min >= 500 && max >= min && max <= 5_000_000) return { min, max };
  }
  const shorthand =
    /(?:awards?|grants?|funding|up to|maximum)\b[^.!?]{0,60}?\$\s?(\d{1,3}(?:\.\d+)?)\s*[kK]\s*(?:to|-|–|—)\s*\$\s?(\d{1,3}(?:\.\d+)?)\s*[kK]\b/iu.exec(
      body,
    );
  if (shorthand?.[1] && shorthand?.[2]) {
    const min = Number(shorthand[1]) * 1000;
    const max = Number(shorthand[2]) * 1000;
    if (min >= 500 && max >= min && max <= 5_000_000) return { min, max };
  }
  const single =
    /(?:awards? (?:of )?up to|up to|maximum (?:award|grant|funding)(?: of)?|grants? of|awards? of)[^.!?\n]{0,20}\$\s?([\d,]{3,12})/iu.exec(
      body,
    );
  if (single?.[1]) {
    const before = body.slice(Math.max(0, single.index - 40), single.index).toLowerCase();
    if (!/\b(?:allocated|total|budget|program funding|funding pool)\b/u.test(before)) {
      const parsed = numbers(`$${single[1]}`);
      if (parsed.length) return { min: 0, max: parsed[0] };
    }
  }
  const namedAmount =
    /(?:win|award(?:s|ing)?|give(?:s|away)?|apply\s+(?:for|to\s+win)|grant\s+of|current\s+grant)[^.!?\n]{0,40}?\$\s?([\d,]{4,12})\s+(?:[A-Z][A-Za-z’'&-]*\s+){0,5}[Gg]rant\b(?!\s+(?:program|fund|pool|budget))/iu.exec(
      body,
    );
  if (namedAmount?.[1]) {
    const max = Number(namedAmount[1].replace(/,/gu, ""));
    if (max >= 500 && max <= 5_000_000) return { min: 0, max };
  }
  const awarded =
    /\b(?:awards?|awarding|give(?:s|ing(?:\s+away)?)?|win(?:s|ning)?)\b[^.!?\n]{0,25}?\$\s?([\d,]{4,12})(?:\s+[A-Za-z’'&-]+){0,4}\s+grants?\b/iu.exec(
      body,
    );
  if (awarded?.[1]) {
    const max = Number(awarded[1].replace(/,/gu, ""));
    if (max >= 500 && max <= 5_000_000) return { min: 0, max };
  }
  // "three (3) $15,000 Amber Grants will be awarded": the dollar figure sits
  // before the grant name, and the award verb follows the noun.
  const awardedAfter =
    /\$\s?([\d,]{3,12})\s+(?:[A-Z][A-Za-z’'&-]*\s+){0,4}grants?\b[^.!?\n]{0,30}\b(?:will be|are|is)\s+awarded\b/iu.exec(
      body,
    );
  if (awardedAfter?.[1]) {
    const max = Number(awardedAfter[1].replace(/,/gu, ""));
    if (max >= 500 && max <= 5_000_000) return { min: 0, max };
  }
  return { min: 0, max: 0 };
}

/** Who the page says may apply. Only a page that says so changes the default. */
export function eligibilityFromPage(text) {
  const body = String(text ?? "").toLowerCase();
  const nonprofit = /non-?profit|501\s*\(c\)/u.test(body);
  const forProfit = /for[\s-]?profit/u.test(body);
  const business = /\bsmall business(?:es)?\b|\bbusiness(?:es)?\b/u.test(body);
  const nonprofitOnly = /(?:only\s+non-?profits?|non-?profits?\s+only)/u.test(body);
  const nonprofitExcluded =
    /\bnon-?profits?\b[^.]{0,60}\b(?:are\s+not\s+eligible|not\s+eligible|ineligible|cannot\s+apply|can['’]?t\s+apply)\b|(?:can['’]?t|cannot|do(?:es)?\s+not|don['’]?t)\s+(?:apply|be\s+eligible)[^.]{0,120}\bnon-?profits?\b/iu.test(
      body,
    );
  if (nonprofitOnly) return ["nonprofit_501c3"];
  if (nonprofitExcluded && (forProfit || business)) return ["for_profit"];
  if (forProfit && !nonprofit) return ["for_profit"];
  if (business && !nonprofit) return ["for_profit"];
  if (nonprofit && !forProfit && !business) return ["nonprofit_501c3"];
  return ["for_profit", "nonprofit_501c3"];
}

/** A demographic rule the page itself states, so the row is gated. */
export function demographicFromPage(text) {
  const body = String(text ?? "").toLowerCase();
  // "Small, women and minority-owned companies" is open to all small
  // businesses; the set-aside only changes the award size. Do not gate it.
  if (
    /\b(?:small|all|any)\b[^.]{0,80}\b(?:women|woman|minority|veteran|black|hispanic|latino|asian)\b[^.]{0,40}\b(?:owned|business|companies)\b/iu.test(
      body,
    )
  ) {
    return null;
  }
  if (/\b(?:woman|women|female)\b/u.test(body)) return "women_owned";
  if (/\bveteran\b/u.test(body)) return "veteran_owned";
  if (/\b(?:black|african american|minority)\b/u.test(body)) return "minority_owned";
  if (/\bhispanic|latino\b/u.test(body)) return "hispanic_owned";
  if (/\basian\b/u.test(body)) return "asian_owned";
  if (/\bnative american|indigenous\b/u.test(body)) return "indigenous_owned";
  if (/\blgbtq?\b/u.test(body)) return "lgbtq";
  if (/\bdisabilit(?:y|ies)\b/u.test(body)) return "disability_owned";
  if (/\bimmigrant|refugee\b/u.test(body)) return "immigrant_owned";
  if (/\brural\b/u.test(body)) return "rural";
  if (/\bstudent|youth\b/u.test(body)) return "student_founder";
  if (/\bformerly incarcerated|reentry\b/u.test(body)) return "justice_impacted";
  return null;
}

/** True when the page says it costs money to apply. */
export function applicationFeeFromPage(text) {
  const body = String(text ?? "");
  if (NO_FEE_SIGNAL.test(body)) return false;
  return APPLICATION_FEE_SIGNAL.test(body);
}

export function programPageToSiteGrant({ page, url, host, situation, nowIso }) {
  const verdict = verifyProgramPage(page, url, nowIso);
  if (!verdict.ok) return null;
  return programGrantRow({
    verdict,
    text: decodeEntities(page),
    funderRaw: page,
    url,
    host,
    situation,
    nowIso,
  });
}

/**
 * Build a grant row from page text a search reader returned (Exa contents),
 * with the same verification, quote, place rules and no guessed fields.
 */
export function programTextToSiteGrant({ text, title = "", url, host, situation, nowIso }) {
  const rawTitle = String(title ?? "").replace(/\s+/gu, " ").trim().slice(0, 160);
  const verdict = verifyProgramText({ text, title: rawTitle, url, nowIso });
  if (!verdict.ok) return null;
  const clean = plainText(text);
  const parts = rawTitle.split(/\s+[|–—-]\s+/u);
  const siteName = parts.length > 1 ? parts.slice(1).join(" ").trim() : "";
  const meta =
    siteName && siteName.length <= 60
      ? `<meta property="og:site_name" content="${siteName.replace(/["<>]/gu, " ")}">`
      : "";
  const funderRaw = `<!doctype html><html><head><title>${rawTitle.replace(/[<>]/gu, " ")}</title>${meta}</head><body>${clean.replace(/[<>]/gu, " ")}</body></html>`;
  return programGrantRow({
    verdict,
    text: clean,
    funderRaw,
    url,
    host,
    situation,
    nowIso,
  });
}

function programGrantRow({ verdict, text, funderRaw, url, host, situation, nowIso }) {
  const funder = funderNameFromPage(funderRaw, host);
  if (isJunkListingFunder(funder)) return null;
  const deadline = deadlineFromPage(text, nowIso);
  const rolling = !deadline && ROLLING_SIGNAL.test(text);
  const amount = amountFromPage(text);
  const eligibility = eligibilityFromPage(text);
  const pageTag = demographicFromPage(text);
  // A landing page can hide the fee that the application page charges. These
  // hosts are known to charge, so their pages are never marked free.
  const knownPaidHost = /(^|\.)(?:ambergrantsforwomen\.com|hersuitespot\.com)$/u.test(host);
  const isFree = !knownPaidHost && !applicationFeeFromPage(text);
  // A city, county or state page is not a national program. This used to be
  // hard-coded to "national" for every discovered page, so a Madison facade
  // grant was offered to founders in every state.
  const scope = deriveGeographicScope({
    url,
    host,
    title: verdict.title,
    funder,
    text: plainText(text),
  });
  const facts = [
    deadline
      ? `closes ${deadline}`
      : rolling
        ? "rolling applications"
        : "no closing date printed on the page",
    amount.max > 0
      ? amount.min > 0
        ? `awards of ${usd(amount.min)} to ${usd(amount.max)}`
        : `awards up to ${usd(amount.max)}`
      : "no award amount printed on the page",
  ].join("; ");
  const summary =
    `Live page checked ${nowIso.slice(0, 10)}: ${verdict.snippet}. ` +
    `deadline and amount read from the funder's page on ${nowIso.slice(0, 10)} — ${facts}. ` +
    `Geography: ${scope.basis}. ` +
    `This is ${funder}'s own page, found by searching for “${situation.search}” work. ` +
    "Confirm the current cycle and eligibility on the funder's page before applying.";
  return rowFor({
    id: `web-${situation.key}-${slug(host + url, 70)}`,
    situation,
    title: verdict.title,
    funder,
    url,
    summary,
    prerequisites: [
      deadline
        ? `Page printed a closing date of ${deadline}; confirm it is still open`
        : rolling
          ? "The page offers rolling applications; confirm the current cycle"
          : "No closing date was printed; confirm the current cycle",
      amount.max > 0
        ? "Award size was read from the page; confirm the current round's amount"
        : "Award size was not printed on the page",
      ...(isFree ? [] : ["The page states an application fee; this is not free to apply"]),
    ],
    funderType: /\.(?:gov|us|mil)$/u.test(host) ? "government" : "nonprofit",
    source: SOURCE_SYSTEMS.web,
    externalId: `${situation.key}:${host}`,
    nowIso,
    deadline,
    amount,
    eligibility,
    scope,
    demographicTag: pageTag,
    isFreeToApply: isFree,
    isRolling: rolling,
    // A page that carries its own application route, or one submission portal
    // beside apply wording, is an application rather than a directory entry.
    appliesDirectly: verdict.routeOwn === true || verdict.routePortal === true,
  });
}

// ---------------------------------------------------------------------------
// Geography: which applicants a discovered page is actually for
// ---------------------------------------------------------------------------

const STATE_NAMES = Object.freeze({
  Alabama: "AL",
  Alaska: "AK",
  Arizona: "AZ",
  Arkansas: "AR",
  California: "CA",
  Colorado: "CO",
  Connecticut: "CT",
  Delaware: "DE",
  "District of Columbia": "DC",
  Florida: "FL",
  Georgia: "GA",
  Hawaii: "HI",
  Idaho: "ID",
  Illinois: "IL",
  Indiana: "IN",
  Iowa: "IA",
  Kansas: "KS",
  Kentucky: "KY",
  Louisiana: "LA",
  Maine: "ME",
  Maryland: "MD",
  Massachusetts: "MA",
  Michigan: "MI",
  Minnesota: "MN",
  Mississippi: "MS",
  Missouri: "MO",
  Montana: "MT",
  Nebraska: "NE",
  Nevada: "NV",
  "New Hampshire": "NH",
  "New Jersey": "NJ",
  "New Mexico": "NM",
  "New York": "NY",
  "North Carolina": "NC",
  "North Dakota": "ND",
  Ohio: "OH",
  Oklahoma: "OK",
  Oregon: "OR",
  Pennsylvania: "PA",
  "Rhode Island": "RI",
  "South Carolina": "SC",
  "South Dakota": "SD",
  Tennessee: "TN",
  Texas: "TX",
  Utah: "UT",
  Vermont: "VT",
  Virginia: "VA",
  Washington: "WA",
  "West Virginia": "WV",
  Wisconsin: "WI",
  Wyoming: "WY",
});

const STATE_CODE_SET = new Set(Object.values(STATE_NAMES));

/**
 * Municipal hosts checked by hand. A city's economic-development site rarely
 * prints "City of …" in its own heading, so the location comes from the host.
 * Every entry names a page that publishes its own program rules.
 */
const MUNICIPAL_HOST_SCOPE = Object.freeze({
  "cityofnewburgh-ny.gov": { level: "city", city: "Newburgh", state: "NY" },
  "cityofmadison.com": { level: "city", city: "Madison", state: "WI" },
  "baltimoredevelopment.com": { level: "city", city: "Baltimore", state: "MD" },
  "minneapolismn.gov": { level: "city", city: "Minneapolis", state: "MN" },
  "nnva.gov": { level: "city", city: "Newport News", state: "VA" },
});

/** Federal departments and agencies whose own pages serve the whole country. */
const FEDERAL_HOSTS = Object.freeze([
  "sba.gov",
  "grants.gov",
  "usda.gov",
  "eda.gov",
  "nist.gov",
  "treasury.gov",
  "hhs.gov",
  "ed.gov",
  "doi.gov",
  "epa.gov",
  "nsf.gov",
  "hud.gov",
  "dol.gov",
  "commerce.gov",
  "state.gov",
  "va.gov",
  "gsa.gov",
  "nih.gov",
  "usaspending.gov",
]);

/** A host that is a state government's own site, e.g. maryland.gov or ny.gov. */
function stateFromHost(host) {
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const root = labels.at(-2);
  const tld = labels.at(-1);
  if (tld === "us" && labels.length >= 3 && /^[a-z]{2}$/u.test(labels.at(-3))) {
    return labels.at(-3).toUpperCase();
  }
  if (tld === "gov" && /^[a-z]{2}$/u.test(root) && STATE_CODE_SET.has(root.toUpperCase())) {
    return root.toUpperCase();
  }
  const name = Object.keys(STATE_NAMES).find(
    (state) => state.toLowerCase().replace(/\s+/gu, "") === root,
  );
  return name ? STATE_NAMES[name] : null;
}

function isFederalHost(host) {
  return FEDERAL_HOSTS.some((federal) => host === federal || host.endsWith(`.${federal}`));
}

/** Every two-letter state code the text writes as "City, ST" or a full state name. */
export function statesInText(text) {
  const body = String(text ?? "");
  const found = new Set();
  for (const match of body.matchAll(
    /\b[A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3},\s*([A-Z]{2})\b/gu,
  )) {
    if (STATE_CODE_SET.has(match[1])) found.add(match[1]);
  }
  for (const [name, code] of Object.entries(STATE_NAMES)) {
    if (new RegExp(`\\b${name}\\b`, "u").test(body)) found.add(code);
  }
  return [...found];
}

const LOCAL_PLACE = /\b(?:City|Town|Village|Borough|Township|County|Parish)\s+of\s+[A-Z][a-z]/u;
const LOCAL_WORDING =
  /\b(?:city|county|municipal)\s+(?:government|limits?|residents?|businesses|program)\b|\b(?:within|inside)\s+the\s+city\b/iu;
const NATIONAL_WORDING =
  /\b(?:nationwide|nation-wide|national program|national competition|all (?:50|fifty) states|across the (?:country|united states)|anywhere in the (?:u\.s\.|united states))\b/iu;

/** Strip tags and entities so geography words are readable. */
function plainText(value) {
  return decodeEntities(String(value ?? "").replace(/<[^>]+>/gu, " "))
    .replace(/\s+/gu, " ")
    .trim();
}

/**
 * Where a discovered page says its program applies, and why. Only the page (or a
 * hand-checked municipal host) is allowed to decide: a page that names no
 * geography is left unstated rather than being promoted to a nationwide
 * program, and only explicit national wording makes a row national.
 */
export function deriveGeographicScope({ url = "", host = "", title = "", funder = "", text = "" }) {
  let cleanHost = String(host ?? "")
    .toLowerCase()
    .replace(/^www\./u, "");
  if (!cleanHost) {
    try {
      cleanHost = new URL(url).hostname.toLowerCase().replace(/^www\./u, "");
    } catch {
      cleanHost = "";
    }
  }
  const body = [title, funder, text].filter(Boolean).join(" ");
  const stated = statesInText(body);

  const municipal = MUNICIPAL_HOST_SCOPE[cleanHost];
  if (municipal) {
    return {
      restriction: municipal.level,
      states: [municipal.state],
      scope: {
        level: "local_county",
        allowedStates: [municipal.state],
        allowedCities: [municipal.city],
      },
      basis: `${municipal.city}, ${municipal.state} city program (published on ${cleanHost})`,
    };
  }

  const localPlace = LOCAL_PLACE.test(body);
  const localWording = localPlace || LOCAL_WORDING.test(body);
  if (localWording) {
    const county = /\b(?:County|Parish)\b/u.test(body) && !localPlace;
    const state = stated[0] ?? (cleanHost ? stateFromHost(cleanHost) : null);
    return {
      restriction: county ? "county" : "city",
      states: state ? [state] : [],
      scope: {
        level: "local_county",
        allowedStates: state ? [state] : [],
      },
      basis: state
        ? `local ${county ? "county" : "city"} program named on the page (${state})`
        : "local program named on the page, state not stated",
    };
  }

  const hostState = cleanHost ? stateFromHost(cleanHost) : null;
  if (hostState) {
    return {
      restriction: "state",
      states: [hostState],
      scope: { level: "state_specific", allowedStates: [hostState] },
      basis: `${hostState} state program (published on ${cleanHost})`,
    };
  }

  if (NATIONAL_WORDING.test(body) || (cleanHost && isFederalHost(cleanHost))) {
    return {
      restriction: "national",
      states: [],
      scope: { level: "national", allowedStates: [] },
      basis: "national scope stated on the page",
    };
  }

  const stateWording = /\bState of ([A-Z][a-z]+)/u.exec(body);
  if (stateWording) {
    const code =
      STATE_NAMES[stateWording[1]] ??
      Object.entries(STATE_NAMES).find(([name]) => name.split(" ")[0] === stateWording[1])?.[1];
    if (code) {
      return {
        restriction: "state",
        states: [code],
        scope: { level: "state_specific", allowedStates: [code] },
        basis: `page names the State of ${stateWording[1]}`,
      };
    }
  }

  // A state named only as the funder's address ("a foundation in Baltimore, MD")
  // is not an eligibility rule, so the row stays unstated rather than claiming
  // that state program's border.
  return {
    restriction: null,
    states: [],
    scope: { level: "national", allowedStates: [] },
    basis: "no geography named; open to all states until the funder says otherwise",
  };
}

/** Directory tier that follows the program's real geography and funder. */
function tierFor(scope, funderType) {
  if (scope?.restriction === "city" || scope?.restriction === "county") {
    return { poolTier: "state_territory", grantTier: "Local" };
  }
  if (scope?.restriction === "state") {
    return { poolTier: "state_territory", grantTier: "State" };
  }
  if (funderType === "private_foundation" || funderType === "nonprofit") {
    return { poolTier: "foundation", grantTier: "Foundation" };
  }
  return { poolTier: "federal", grantTier: "Federal" };
}

// ---------------------------------------------------------------------------
// Admission gate: the one place the "is this a grant we may add" rules live
// ---------------------------------------------------------------------------

/** Anything else would be an invented or unpublishable deadline. */
const ALLOWED_DEADLINES = new Set(["Check Current Cycle", "Rolling"]);

/** Wording that offers an ongoing or monthly application window. */
const ROLLING_SIGNAL =
  /\b(?:rolling(?:\s+basis)?|year[- ]round|ongoing(?:\s+basis)?|continuous(?:\s+basis)?|accepted at any time|applications? (?:are )?(?:accepted and reviewed|accepted|reviewed) (?:on a )?rolling|accepted and reviewed as we receive them|as we receive them|every month|monthly (?:grant|deadline|cycle)|open until funds?|until funds? (?:are )?(?:exhausted|run out|depleted)|while (?:program )?funding (?:remains|is) available|while funds? (?:last|remain|are available)|first[- ]come,?\s+first[- ]serv(?:ed|e)|open cycle|now accepting applications)\b/iu;

/** True when the page's own words promise rolling, ongoing or first-come intake. */
export function rollingFromText(text) {
  return ROLLING_SIGNAL.test(String(text ?? ""));
}

function rowFor({
  situation,
  id,
  title,
  funder,
  url,
  summary,
  prerequisites,
  funderType,
  source,
  externalId,
  nowIso,
  deadline = null,
  amount = { min: 0, max: 0 },
  eligibility = null,
  demographicTag = null,
  isFreeToApply = true,
  appliesDirectly = false,
  isRolling = false,
  scope = null,
}) {
  const tag = demographicTag ?? situation?.tag ?? null;
  const resolvedScope = scope ?? {
    restriction: null,
    states: [],
    scope: { level: "national", allowedStates: [] },
    basis: "geography not checked",
  };
  const storedScope = resolvedScope.basis
    ? { ...resolvedScope.scope, basis: resolvedScope.basis }
    : resolvedScope.scope;
  const tier = tierFor(resolvedScope, funderType);
  return {
    id,
    pool_tier: tier.poolTier,
    grant_tier: tier.grantTier,
    title,
    funder_name: funder,
    funder,
    funder_type: funderType,
    award_floor: amount.min,
    award_ceiling: amount.max,
    amount_min: amount.min,
    amount_max: amount.max,
    min_months_in_business: null,
    // A state- or city-scoped row carries its state, so the feed's state filter
    // and the location check both keep it away from other states' applicants.
    eligible_states: resolvedScope.states,
    states: resolvedScope.states,
    application_time_minutes: null,
    deadline: isRolling ? "Rolling" : (deadline ?? "Check Current Cycle"),
    open_date: null,
    close_date: isRolling ? null : deadline,
    is_rolling: isRolling,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: eligibility ?? ["for_profit", "nonprofit_501c3"],
    demographic_set_asides: tag ? [tag] : [],
    demographic_tags: tag ? [tag] : [],
    requires_strict_demographic: Boolean(tag),
    required_documents: [],
    stage_tags: ["0_plus", "all_stages"],
    geographic_restriction: resolvedScope.restriction,
    geographic_scope: storedScope,
    application_method: "online_portal",
    direct_apply_url: url,
    official_application_url: url,
    portal_url: url,
    source_solicitation_url: url,
    is_free_to_apply: isFreeToApply,
    // A directory entry links out; a program with its own application route can
    // be ranked and drafted from.
    directory_only: !appliesDirectly,
    // The verifier only accepts a page that offers an application route and does
    // not say it is closed, so an applicable program is open. Without that, a row
    // with no printed closing date is treated as closed by the feed.
    status: appliesDirectly ? "open" : "unknown",
    summary_text: summary,
    prerequisites,
    source_system: source,
    source_external_id: externalId,
    last_synced_at: nowIso,
    updated_at: nowIso,
  };
}

/**
 * Why a row may not be written, or null when it is publishable. Every source goes
 * through this before the upsert, so a new source cannot quietly add a loan, an
 * invented date, a guessed amount, or an ungated demographic listing.
 */
export function admissionProblem(row) {
  if (!row || typeof row !== "object") return "not a row";
  if (!cleanText(row.id, 200) || !/^[a-z0-9-]+$/u.test(row.id)) return "id must be a slug";
  if (!cleanText(row.title, 200) || row.title.trim().length < 8) return "title too short";
  if (row.title.length > 160) return "title too long";
  if (!cleanText(row.funder_name, 160)) return "no named funder";
  if (!/^https:\/\//u.test(String(row.portal_url ?? ""))) return "source must be https";
  if (isJunkListingFunder(row.funder_name)) {
    return "funder name is a policy or footer label, not a funder";
  }
  if (isJunkProgramPage(row.portal_url, row.title, row.funder_name)) {
    return "privacy, sign-in, help, certification or article page, not a grant program";
  }
  if (row.is_free_to_apply !== true) return "page charges an application fee";
  // A stated deadline or amount is published only when the row records that it
  // was read off the funder's page on a date, so nothing is ever inferred.
  const pageEvidence = /read from the funder's page on \d{4}-\d{2}-\d{2}/u.test(
    String(row.summary_text ?? ""),
  );
  const isoDeadline = /^\d{4}-\d{2}-\d{2}$/u.test(String(row.deadline));
  if (!ALLOWED_DEADLINES.has(row.deadline)) {
    if (!(pageEvidence && isoDeadline && row.close_date === row.deadline)) {
      return "deadline must be unstated or read from the page";
    }
  }
  if ((row.award_floor !== 0 || row.award_ceiling !== 0) && !pageEvidence) {
    return "no award amount may be stated without page evidence";
  }
  if (row.directory_only === false) {
    if (!(pageEvidence && String(row.direct_apply_url) === String(row.portal_url))) {
      return "a non-directory row needs its own application route";
    }
  } else if (row.directory_only !== true) {
    return "directory_only must be stated";
  }
  if (!Array.isArray(row.prerequisites) || row.prerequisites.length === 0) return "no caveats";
  if (!isNonDilutiveTitle(row.title)) return "title reads as a repayable or dilutive instrument";
  if (!isNonDilutiveText(row.summary_text ?? ""))
    return "summary reads as a repayable or dilutive instrument";
  const hasTag = Array.isArray(row.demographic_set_asides) && row.demographic_set_asides.length > 0;
  if (hasTag !== row.requires_strict_demographic) {
    return "a tagged row must be strict-demographic and an untagged row must not be";
  }
  return null;
}
