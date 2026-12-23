import { daysUntil, type EntityMode, type LiveGrant } from "./rules";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.replace(/[$,]/g, "").trim();
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function text(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const APPLICANT_TYPE_LABELS: Record<string, string> = {
  state_governments: "State governments",
  county_governments: "County governments",
  city_or_township_governments: "City or township governments",
  special_district_governments: "Special district governments",
  independent_school_districts: "Independent school districts",
  public_and_state_institutions_of_higher_education:
    "Public and State controlled institutions of higher education",
  private_institutions_of_higher_education: "Private institutions of higher education",
  federally_recognized_native_american_tribal_governments:
    "Native American tribal governments (Federally recognized)",
  other_native_american_tribal_organizations:
    "Native American tribal organizations (other than Federally recognized tribal governments)",
  public_and_indian_housing_authorities: "Public Housing Authorities/Indian Housing Authorities",
  nonprofits_non_higher_education_with_501c3: "Nonprofits with 501(c)(3) status",
  nonprofits_non_higher_education_without_501c3: "Nonprofits without 501(c)(3) status",
  individuals: "Individuals",
  for_profit_organizations_other_than_small_businesses:
    "For profit organizations other than small businesses",
  small_businesses: "Small businesses",
  other: "Others",
  unrestricted: "Unrestricted",
};

function humanize(value: string): string {
  const label = value.replace(/_/g, " ").trim();
  return label ? label[0]!.toUpperCase() + label.slice(1) : "";
}

function applicantLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  const key = value.trim();
  if (!key) return "";
  return APPLICANT_TYPE_LABELS[key] ?? humanize(key);
}

function applicantLabels(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(applicantLabel).filter(Boolean);
}

function categoryLabels(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? humanize(item) : ""))
    .filter(Boolean);
}

const APPLICANT_FILTERS: Record<EntityMode, string[]> = {
  forprofit: [
    "small_businesses",
    "for_profit_organizations_other_than_small_businesses",
    "unrestricted",
  ],
  nonprofit: [
    "nonprofits_non_higher_education_with_501c3",
    "nonprofits_non_higher_education_without_501c3",
    "unrestricted",
  ],
};

/**
 * Simpler.Grants.gov requires a pagination object and rejects an empty query.
 * Keep only posted notices that small businesses, nonprofits or unrestricted
 * applicants can use, and widen multi-word queries with OR so relevant notices
 * are not lost when one word is absent from the notice text.
 */
export function buildSimplerSearchBody(query: string, mode: EntityMode): JsonRecord {
  const trimmed = query.trim().slice(0, 350);
  const body: JsonRecord = {
    filters: {
      opportunity_status: { one_of: ["posted"] },
      applicant_type: { one_of: APPLICANT_FILTERS[mode] },
    },
    pagination: {
      page_offset: 1,
      page_size: 50,
      ...(trimmed
        ? {}
        : { sort_order: [{ order_by: "post_date", sort_direction: "descending" }] }),
    },
  };
  if (trimmed) {
    body["query"] = trimmed;
    body["query_operator"] = "OR";
  }
  return body;
}

export function simplerSearchItems(response: unknown): JsonRecord[] {
  if (!isRecord(response)) return [];
  const data = response["data"];
  if (Array.isArray(data)) return data.filter(isRecord);
  const opportunities = response["opportunities"];
  if (Array.isArray(opportunities)) return opportunities.filter(isRecord);
  return [];
}

/**
 * Map one Simpler.Grants.gov opportunity. Return null for forecasted, closed or
 * archived records, and never invent a close date from the post date.
 */
export function mapSimplerOpportunity(item: unknown, query?: string): LiveGrant | null {
  if (!isRecord(item)) return null;
  const status = text(item["opportunity_status"]).toLowerCase();
  if (status && status !== "posted") return null;
  const summary = isRecord(item["summary"]) ? item["summary"] : item;

  const rawId = text(
    item["opportunity_id"] ?? item["id"] ?? summary["opportunity_id"],
  );
  const oppNumber = text(
    item["opportunity_number"] ?? summary["opportunity_number"] ?? rawId,
  );
  const title = text(item["opportunity_title"] ?? summary["opportunity_title"]);
  if (!rawId || !title) return null;

  const agency =
    text(item["agency_name"] ?? summary["agency_name"]) ||
    text(item["agency"] ?? summary["agency"]) ||
    "Federal Agency";
  const closeDate = text(summary["close_date"] ?? item["close_date"]);
  const openDate = text(summary["post_date"] ?? item["post_date"]);
  const costSharing = summary["is_cost_sharing"] ?? item["is_cost_sharing"];
  const hasCostShare = costSharing === true || costSharing === "true";
  const eligibility = applicantLabels(
    summary["applicant_types"] ?? item["applicant_types"],
  );
  const categories = categoryLabels(
    summary["funding_categories"] ?? item["funding_categories"],
  );
  const description = text(
    summary["summary_description"] ?? summary["description"] ?? item["description"],
  );
  const eligibilityNotes = text(
    summary["applicant_eligibility_description"] ?? item["applicant_eligibility_description"],
  );
  const awarded = query?.trim();

  return {
    id: `simpler-${rawId}`,
    number: oppNumber || rawId,
    title,
    agency,
    openDate,
    closeDate,
    daysLeft: closeDate ? daysUntil(closeDate) : null,
    awardCeiling: num(summary["award_ceiling"] ?? item["award_ceiling"]),
    awardFloor: num(summary["award_floor"] ?? item["award_floor"]),
    numberOfAwards: num(
      summary["expected_number_of_awards"] ?? item["expected_number_of_awards"],
    ),
    eligibility,
    categories,
    url: `https://simpler.grants.gov/opportunity/${encodeURIComponent(rawId)}`,
    ...(awarded ? { matchedKeyword: awarded } : {}),
    grantTier: "Federal",
    geographicRestriction: "national",
    costSharePercentage: hasCostShare ? null : 0,
    prerequisites: hasCostShare ? ["Cost-share/match"] : [],
    description,
    eligibilityNotes,
  };
}
