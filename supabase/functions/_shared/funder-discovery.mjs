// Funder discovery from public award records.
//
// The directory used to grow one hand-written row at a time: a new situation
// (reentry, immigrants, recovery) appeared and somebody had to go find programs
// and type them in. That is a list that is always one situation behind.
//
// This module flips the unit of maintenance. Instead of a row per program, there
// is a row per *situation the quiz already asks about*. For each situation the
// nightly sync asks USAspending's public award API which funders actually paid
// for that kind of work, and regenerates their directory entries. A new award
// shows up upstream; a new funder appears here without a code change.
//
// What this record can and cannot claim is fixed here too. An award is money
// that was already spent — it is not an open application, so every row is
// directory-only, carries no invented deadline or amount, and links to the
// funder's own page. Amounts and counts come only from the payload.

export const SOURCE_SYSTEM = "usaspending_discovery";

const USASPENDING_SEARCH = "https://api.usaspending.gov/api/v2/search/spending_by_award/";
const USASPENDING_AGENCY = "https://www.usaspending.gov/agency/";

/** Grant-type award codes only: block, formula, project and cooperative agreements. */
const GRANT_AWARD_TYPES = Object.freeze(["02", "03", "04", "05"]);

/**
 * One entry per situation, not per program. `demographicTag` marks situations
 * that describe the applicant rather than the work: those rows are gated behind
 * the same strict-demographic rule as the rest of the directory, so an applicant
 * who never claimed the tag never sees them.
 */
export const SITUATIONS = Object.freeze([
  {
    key: "reentry",
    label: "Reentry and second-chance work",
    keywords: ["reentry", "formerly incarcerated"],
    demographicTag: "justice_impacted",
  },
  {
    key: "immigrant",
    label: "Immigrant and refugee founders",
    keywords: ["immigrant entrepreneur", "refugee entrepreneur"],
    demographicTag: "immigrant_owned",
  },
  {
    key: "veteran",
    label: "Veteran-owned businesses",
    keywords: ["veteran-owned small business", "service-disabled veteran"],
    demographicTag: "veteran_owned",
  },
  {
    key: "women",
    label: "Women-owned businesses",
    keywords: ["women-owned small business", "women entrepreneur"],
    demographicTag: "women_owned",
  },
  {
    key: "minority",
    label: "Minority-owned businesses",
    keywords: ["minority business enterprise", "socially disadvantaged business"],
    demographicTag: "minority_owned",
  },
  {
    key: "rural",
    label: "Rural businesses",
    keywords: ["rural small business", "rural entrepreneurship"],
    demographicTag: "rural",
  },
  {
    key: "disability",
    label: "Businesses owned by people with disabilities",
    keywords: ["disability-owned business", "disabled entrepreneur"],
    demographicTag: "disability_owned",
  },
  {
    key: "youth",
    label: "Young and student founders",
    keywords: ["opportunity youth", "youth entrepreneurship"],
    demographicTag: null,
  },
  {
    key: "recovery",
    label: "Recovery and substance-use workforce",
    keywords: ["recovery workforce", "substance use disorder employment"],
    demographicTag: null,
  },
  {
    key: "agriculture",
    label: "Farming and food producers",
    keywords: ["beginning farmer", "local food producer"],
    demographicTag: null,
  },
  {
    key: "childcare",
    label: "Child care businesses",
    keywords: ["child care small business", "child care provider"],
    demographicTag: null,
  },
  {
    key: "manufacturing",
    label: "Small manufacturers",
    keywords: ["small manufacturer", "advanced manufacturing"],
    demographicTag: null,
  },
]);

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

/**
 * The USAspending request for one situation. The first keyword is used alone:
 * the API treats extra keywords loosely, and a precise phrase keeps the award
 * list about the situation instead of about the word "program".
 */
export function usaspendingRequest(situation, period = defaultPeriod()) {
  const keyword = String(situation?.keywords?.[0] ?? "").trim();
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

function finiteAmount(value) {
  const amount = typeof value === "string" ? Number(value.replace(/[$,]/gu, "")) : value;
  return typeof amount === "number" && Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function cleanText(value, max = 160) {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "";
}

function agencySlug(value) {
  return cleanText(value, 120)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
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
      agencySlug: agencySlug(agency),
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
    if (/^\d{4}-\d{2}-\d{2}$/u.test(start) && (!entry.latestAwardDate || start > entry.latestAwardDate)) {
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

function usd(value) {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

/**
 * One directory row for one funder and one situation. Amounts appear only inside
 * the sentence that attributes them to the award record, so nothing on the card
 * reads as a sum the applicant could apply for today.
 */
export function funderLeadToSiteGrant(lead, situation, nowIso) {
  const tag = situation?.demographicTag ?? null;
  const keyword = String(situation?.keywords?.[0] ?? "").trim();
  const slug = lead.agencySlug || agencySlug(lead.agency) || "funder";
  const periodEnd = lead.latestAwardDate ? lead.latestAwardDate.slice(0, 4) : "";
  const awardWord = lead.awardCount === 1 ? "award" : "awards";
  const recipientNote = lead.sampleRecipients.length
    ? ` Recipients include ${lead.sampleRecipients.join(" and ")}.`
    : "";
  const agencyPage = lead.agencySlug ? `${USASPENDING_AGENCY}${lead.agencySlug}` : "";

  return {
    id: `discovered-${situation.key}-${slug}`,
    pool_tier: "federal",
    grant_tier: "Federal",
    title: `${situation.label}: ${lead.agency} award record`,
    funder_name: lead.agency,
    funder: lead.agency,
    funder_type: "government",
    award_floor: 0,
    award_ceiling: 0,
    amount_min: 0,
    amount_max: 0,
    min_months_in_business: null,
    eligible_states: ["ALL"],
    states: ["ALL"],
    application_time_minutes: null,
    deadline: "Check Current Cycle",
    open_date: null,
    close_date: null,
    is_rolling: false,
    cost_sharing_required: false,
    cost_sharing_percentage: null,
    eligible_entity_types: ["for_profit", "nonprofit_501c3"],
    demographic_set_asides: tag ? [tag] : [],
    demographic_tags: tag ? [tag] : [],
    requires_strict_demographic: Boolean(tag),
    required_documents: [],
    stage_tags: ["0_plus", "all_stages"],
    geographic_restriction: "national",
    geographic_scope: { level: "national", allowedStates: [] },
    application_method: "online_portal",
    direct_apply_url: agencyPage,
    official_application_url: agencyPage,
    portal_url: agencyPage,
    source_solicitation_url: agencyPage,
    is_free_to_apply: true,
    directory_only: true,
    status: "unknown",
    summary_text:
      `Public USAspending award record: ${lead.awardCount} federal ${awardWord} totaling ` +
      `${usd(lead.totalAwarded)} for work matching “${keyword}”${periodEnd ? `, most recently in ${periodEnd}` : ""}.` +
      `${recipientNote} These are closed awards, not an open application — they show which funder pays for this work.` +
      " Confirm current opportunities and eligibility with the funder before applying.",
    prerequisites: [
      "Derived from closed federal awards, not a current notice",
      `Confirm whether ${lead.agency} has an open cycle for this work`,
    ],
    source_system: SOURCE_SYSTEM,
    source_external_id: `${situation.key}:${slug}`,
    last_synced_at: nowIso,
    updated_at: nowIso,
  };
}

export function buildDiscoveredRows({ situation, payload, nowIso, limit = 4 }) {
  if (!situation?.key) return [];
  return parseAwardLeads(payload, limit)
    .map((lead) => funderLeadToSiteGrant(lead, situation, nowIso))
    .filter((row) => row.portal_url.startsWith("https://") && row.directory_only === true);
}
