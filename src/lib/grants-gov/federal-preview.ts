import { daysUntil, grantUrl, isOtherStateOnly } from "./rules";
import { parseGrantsGovSearchResponse } from "./search-response";
import { isNonDilutiveListing } from "@/lib/grants/feed-policy";
import type { PreviewProgram, PreviewRegion } from "@/lib/grants/preview-ranking";
import { localToday, regionFromText, setAsidesFromText } from "@/lib/grants/preview-fit";
import { federalGeographicScope } from "@/lib/grants/federal-geography";
import { resolveAwardOdds } from "@/lib/grants/award-odds";
import { hasDeadlineDetail, resolveDeadlineDetail } from "@/lib/grants/deadline-detail";
import { hasFunderIdentity, resolveFunderIdentity } from "@/lib/grants/funder-identity";

/**
 * Pure federal preview builder: Grants.gov Search2 and fetchOpportunity, with
 * no TanStack server function, Supabase client or USAspending lookup. The
 * snapshot generator runs it on GitHub Actions; the Worker only reads its
 * saved rows from the directory snapshot.
 *
 * Grants.gov's Search2 API is free and needs no key. The search answers with
 * real titles, numbers and close dates; the listing itself supplies the amount
 * and the applicant types, so the card can say who actually qualifies. Nothing
 * here is typed in by hand, and a hit that is a loan or a closed round is
 * dropped before it reaches a card.
 */
const GRANTS_GOV_API = "https://api.grants.gov/v1/api";
const GRANTS_GOV_SEARCH = `${GRANTS_GOV_API}/search2`;
export const PREVIEW_FEDERAL_ROWS = 10;
const PREVIEW_DETAIL_LOOKUPS = 40;
const DETAIL_CONCURRENCY = 6;
const MAX_ROWS_PER_AGENCY = 2;
// The first page is mostly NIH research. Read four pages so the non-research
// notices from DOD, USDA, HHS, NEA, SBA and the other agencies are in reach.
const SEARCH_STARTS = [0, 100, 200, 300];

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strip(value: string): string {
  return value
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/giu, " ")
    .replace(/&amp;/giu, "&")
    .replace(/&#39;|&apos;/giu, "'")
    .replace(/&quot;/giu, '"')
    .replace(/\s+/gu, " ")
    .trim();
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[$,\s]/gu, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** The fields the public federal preview reads from a notice detail. */
export type FederalPreviewDetail = {
  agencyName: string;
  responseDate: string;
  assistUrl: string | null;
  description: string;
  awardCeiling: number | null;
  numberOfAwards: number | null;
  costSharing: boolean | null;
  eligibilityNotes: string;
  eligibility: string[];
};

/** Parse one Grants.gov fetchOpportunity response. Kept pure for tests. */
export function parseFederalPreviewDetail(response: unknown): FederalPreviewDetail {
  const payload: JsonRecord =
    isJsonRecord(response) && isJsonRecord(response["data"])
      ? response["data"]
      : isJsonRecord(response)
        ? response
        : {};
  const raw = isJsonRecord(payload["synopsis"]) ? payload["synopsis"] : {};
  const forecast = isJsonRecord(payload["forecast"]) ? payload["forecast"] : {};
  const active = Object.keys(raw).length ? raw : forecast;
  const applicantTypes = Array.isArray(active["applicantTypes"]) ? active["applicantTypes"] : [];

  const rawCostSharing = active["costSharing"];
  const costSharing =
    typeof rawCostSharing === "boolean"
      ? rawCostSharing
      : typeof rawCostSharing === "string"
        ? /^(true|yes|y|1)$/i.test(rawCostSharing.trim())
        : null;

  return {
    agencyName: String(active["agencyName"] ?? ""),
    responseDate: String(active["responseDate"] ?? ""),
    assistUrl:
      typeof payload["assistURL"] === "string" && payload["assistURL"]
        ? payload["assistURL"]
        : null,
    description: strip(String(active["synopsisDesc"] ?? "")),
    awardCeiling: toNumber(active["awardCeiling"]),
    numberOfAwards: toNumber(active["numberOfAwards"]),
    costSharing,
    eligibilityNotes: strip(String(active["applicantEligibilityDesc"] ?? "")),
    eligibility: applicantTypes
      .filter(isJsonRecord)
      .map((type) => String(type["description"] ?? "")),
  };
}

const detailCache = new Map<string, { value: FederalPreviewDetail | null; expiresAt: number }>();

async function fetchFederalPreviewDetail(id: string): Promise<FederalPreviewDetail | null> {
  const cached = detailCache.get(id);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  try {
    const response = await fetch(`${GRANTS_GOV_API}/fetchOpportunity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12_000),
      body: JSON.stringify({ opportunityId: Number(id) }),
    });
    if (!response.ok) throw new Error(`Grants.gov detail answered ${response.status}.`);
    const value = parseFederalPreviewDetail(await response.json());
    detailCache.set(id, { value, expiresAt: Date.now() + 10 * 60 * 1000 });
    return value;
  } catch {
    // Remember a failed lookup briefly so one slow notice cannot stall the run.
    detailCache.set(id, { value: null, expiresAt: Date.now() + 60 * 1000 });
    return null;
  }
}

/** "03/04/2027" (Grants.gov) to "2027-03-04". */
function isoDate(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/u);
  if (!match) return /^\d{4}-\d{2}-\d{2}/u.test(value) ? value.slice(0, 10) : null;
  const [, month, day, year] = match;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * One plain sentence about who may apply. The federal text "Others (see text
 * field entitled ...)" is not a sentence a founder can use, so it becomes the
 * honest line and a link instead.
 */
function eligibilitySentence(types: string[], notes: string): string {
  const named = [...new Set(types.map((type) => type.trim()).filter(Boolean))].filter(
    (type) => !/^others?\b/i.test(type),
  );
  const business = named.some((type) => /small business|for.?profit|commercial/i.test(type));
  const other = named.find((type) => /nonprofit|non-profit/i.test(type));
  if (!named.length) return "Eligibility unclear — read the funder page";
  if (business && other) return "Open to for-profit small businesses and nonprofits.";
  if (business) return "Open to for-profit small businesses.";
  if (/others?\s*\(see text field/i.test(notes))
    return "Eligibility unclear — read the funder page";
  return `Open to ${named.slice(0, 2).join(" and ").toLowerCase()}.`;
}

function federalRegion(title: string, description: string, notes: string): PreviewRegion {
  const derived = federalGeographicScope({
    title,
    summary: description,
    eligibilityNotes: notes,
  });
  if (derived && derived.allowedStates.length) {
    return {
      scope: derived.allowedStates.length === 1 ? "state" : "states",
      states: derived.allowedStates,
    };
  }
  return regionFromText(`${title} ${description} ${notes}`);
}

/**
 * A federal notice is nationwide unless its own text names a state or a place.
 * "Scope not stated" is not a restriction; treating it as one hid every federal
 * notice from the public match list.
 */
export function nationwideFederalRegion(region: PreviewRegion): PreviewRegion {
  return region.scope === "unstated" ? { scope: "nationwide", states: [] } : region;
}

/** The agency name from the search hit, never a person's name from the notice. */
export function federalAgencyName(
  hit: Record<string, unknown>,
  detail: { agencyName?: string } | null,
): string {
  const fromHit = String(hit["agency"] ?? "").trim();
  if (fromHit) return fromHit;
  const fromDetail = String(detail?.agencyName ?? "").trim();
  if (
    fromDetail &&
    /\b(?:department|administration|agency|office|service|institute|commission|foundation|corporation|center)\b/iu.test(
      fromDetail,
    )
  ) {
    return fromDetail;
  }
  return "Federal agency";
}

/** Titles and descriptions that are research calls, not a small-business program. */
const RESEARCH_ONLY_NOTICE =
  /\b(?:genomic|genome|clinical trials?|R01|U01|R21|R34|UM1|U24|research program|research project|research center|research grant|research awards?|research service award|training programs?|medical scientist training|fellowship|postdocs?|postdoctoral|academic|university|college|scholarship|dissertation|basic research|translational research)\b/iu;
const NOT_A_COMPETITION =
  /\b(?:notice of intent to award|not a request for applications|no applications? (?:are|will be) (?:accepted|solicited)|intention to fund)\b/iu;
const NON_BUSINESS_NOTICE =
  /\b(?:residential services|home study|post-release services|unaccompanied alien children|social services|child welfare|foster care|rental assistance|housing assistance|test agency|IVV-FT-OPP)\b/iu;

/**
 * True when the notice is a research or academic call that a shop cannot use.
 * SBIR and STTR are research programs for small businesses, so they stay.
 */
export function isResearchOnlyFederalNotice(title: string, description = ""): boolean {
  const text = `${title} ${description.slice(0, 600)}`;
  if (/\bSBIR\b|\bSTTR\b/iu.test(text)) return false;
  if (NOT_A_COMPETITION.test(text)) return true;
  // The user asked for DOD coverage. Keep its notices even when the topic is
  // research; the card carries the research warning.
  if (/\bDOD\b|Department of Defense|\bDoW\b/iu.test(text)) return false;
  return RESEARCH_ONLY_NOTICE.test(text);
}

/** A notice a small business cannot use: research, a social service, or a test. */
export function isUnusableFederalNotice(title: string, description = ""): boolean {
  const text = `${title} ${description.slice(0, 600)}`;
  if (NON_BUSINESS_NOTICE.test(text)) return true;
  return isResearchOnlyFederalNotice(title, description);
}

/**
 * Keep a mix of agencies: at most two rows per agency, then fill the rest in
 * close-date order. One agency cannot fill the whole federal section.
 */
export function diversifyFederalRows<T extends { funder_name: string | null }>(
  rows: readonly T[],
  maxRows: number,
  perAgency = MAX_ROWS_PER_AGENCY,
): T[] {
  const kept: T[] = [];
  const overflow: T[] = [];
  const counts = new Map<string, number>();
  for (const row of rows) {
    const agency = (row.funder_name ?? "Federal agency").trim().toLowerCase();
    const count = counts.get(agency) ?? 0;
    if (count < perAgency && kept.length < maxRows) {
      kept.push(row);
      counts.set(agency, count + 1);
    } else {
      overflow.push(row);
    }
  }
  for (const row of overflow) {
    if (kept.length >= maxRows) break;
    kept.push(row);
  }
  return kept.slice(0, maxRows);
}

/** Build the public federal preview rows from Grants.gov. Server/CI only. */
export async function loadFederalPreviewRows(
  today = localToday(),
): Promise<PreviewProgram[]> {
  /**
   * Eligibility code 23 is "Small businesses". The old query used 07, which is
   * "Native American tribal governments", and also forced the business-and-
   * commerce category. That hid every small-business notice from DOD, USDA,
   * HHS, NEA and other agencies whose category is not BC.
   */
  async function searchPage(startRecordNum: number) {
    const response = await fetch(GRANTS_GOV_SEARCH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        keyword: "",
        oppStatuses: "posted",
        sortBy: "closeDate|asc",
        eligibilities: "23",
        rows: 100,
        startRecordNum,
      }),
    });
    if (!response.ok) throw new Error(`Grants.gov answered ${response.status}.`);
    return parseGrantsGovSearchResponse(await response.json()).hits;
  }
  const pages = await Promise.all(SEARCH_STARTS.map((start) => searchPage(start)));
  const byId = new Map<string, (typeof pages)[number][number]>();
  for (const hit of pages.flat()) {
    const id = String(hit["id"] ?? "");
    if (id && !byId.has(id)) byId.set(id, hit);
  }
  const hits = [...byId.values()];

  const open = hits.filter((hit) => {
    // Grants.gov dates are MM/DD/YYYY; daysUntil reads that form, not ISO.
    const close = String(hit["closeDate"] ?? "");
    const left = daysUntil(close);
    const title = String(hit["title"] ?? "");
    return left !== null && left >= 0 && !isOtherStateOnly(title, "");
  });

  // The first 100 hits are mostly NIH research calls. Read the details in small
  // parallel batches so the non-research notices further down the list are not
  // cut off by a slow one-by-one loop.
  const candidates = open
    .filter((hit) => !isUnusableFederalNotice(String(hit["title"] ?? "")))
    .slice(0, PREVIEW_DETAIL_LOOKUPS);
  const details = new Map<string, FederalPreviewDetail | null>();
  for (let index = 0; index < candidates.length; index += DETAIL_CONCURRENCY) {
    const batch = candidates.slice(index, index + DETAIL_CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (hit) => {
        const id = String(hit["id"] ?? "");
        if (!id) return [id, null] as const;
        return [id, await fetchFederalPreviewDetail(id)] as const;
      }),
    );
    for (const [id, detail] of results) if (id) details.set(id, detail);
  }

  const rows: PreviewProgram[] = [];
  for (const hit of candidates) {
    const id = String(hit["id"] ?? "");
    if (!id) continue;
    const title = String(hit["title"] ?? "");
    const detail = details.get(id) ?? null;
    if (isUnusableFederalNotice(title, detail?.description ?? "")) continue;
    if (
      !isNonDilutiveListing(
        title,
        detail?.description ?? "",
        detail?.eligibilityNotes ?? "",
        (detail?.eligibility ?? []).join(" "),
      )
    )
      continue;
    // Search2's eligibility filter is broad: it returned programs whose own
    // applicant list excludes small businesses. The listing decides, not the
    // query, so a shop is never shown money it cannot apply for.
    const appliesToBusiness = (detail?.eligibility ?? []).some((type) =>
      /small business|for.?profit organization/i.test(type),
    );
    if (!appliesToBusiness) continue;
    const close = isoDate(String(hit["closeDate"] ?? ""));
    const description = detail?.description ?? "";
    const notes = detail?.eligibilityNotes ?? "";
    const region = nationwideFederalRegion(federalRegion(title, description, notes));
    const resolvedOdds = resolveAwardOdds({
      text: [title, description, notes].filter(Boolean).join("\n"),
      awardCount: detail?.numberOfAwards,
    });
    const deadlineDetail = resolveDeadlineDetail({
      text: detail?.responseDate ?? "",
      closeDate: close,
      today,
    });
    const awardCount = resolvedOdds.awardCount ?? null;
    const derivedScope = federalGeographicScope({
      title,
      summary: description,
      eligibilityNotes: notes,
    });
    const funder = federalAgencyName(hit, detail);
    const funderIdentity = resolveFunderIdentity({
      name: funder,
      text: [description, notes].filter(Boolean).join("\n"),
      funderType: "government",
      tier: "Federal",
      pageUrl: grantUrl(id),
      siteName: funder,
    });
    rows.push({
      id: `federal-${id}`,
      title,
      funder_name: funder,
      funder,
      funder_identity: hasFunderIdentity(funderIdentity) ? funderIdentity : null,
      amount_max: detail?.awardCeiling ?? null,
      close_date: close,
      award_count: awardCount,
      applicant_count: resolvedOdds.applicantCount ?? null,
      is_rolling: false,
      states: region.scope === "nationwide" ? ["ALL"] : region.states,
      summary_text: description,
      deadline_text: detail?.responseDate ?? null,
      deadline_detail: hasDeadlineDetail(deadlineDetail) ? deadlineDetail : null,
      // A federal notice is national unless its own text names a state or place.
      scope_stated: true,
      origin: "federal",
      keywords: [],
      source_url: grantUrl(id),
      checked_on: today,
      eligibility_line: eligibilitySentence(detail?.eligibility ?? [], notes),
      audience_note: /\bSBIR\b|\bSTTR\b|research|clinical trial/i.test(
        `${title} ${description.slice(0, 300)}`,
      )
        ? "Research and development program. A shop or salon usually cannot use this."
        : null,
      region,
      ...(derivedScope?.allowedCities?.length ? { cities: derivedScope.allowedCities } : {}),
      ...(derivedScope?.allowedCounties?.length ? { counties: derivedScope.allowedCounties } : {}),
      eligible_entity_types: detail?.eligibility ?? [],
      set_asides: setAsidesFromText(`${notes} ${description}`),
      match_required: detail?.costSharing ?? null,
      funding_form: /\breimburs/iu.test(`${description} ${notes}`) ? "reimbursement" : "unstated",
      documents: [],
      apply_url: detail?.assistUrl ?? null,
    });
  }
  return diversifyFederalRows(rows, PREVIEW_FEDERAL_ROWS);
}
