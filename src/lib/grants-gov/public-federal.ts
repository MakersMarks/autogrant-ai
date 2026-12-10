import { createServerFn } from "@tanstack/react-start";
import { daysUntil, grantUrl, isOtherStateOnly } from "./rules";
import { federalOpportunityDetail } from "./grants.functions";
import { parseGrantsGovSearchResponse } from "./search-response";
import { isNonDilutiveListing } from "@/lib/grants/feed-policy";
import type { PreviewProgram } from "@/lib/grants/preview-ranking";
import {
  localToday,
  regionFromText,
  setAsidesFromText,
} from "@/lib/grants/preview-fit";
import type { PreviewRegion } from "@/lib/grants/preview-ranking";

/**
 * Live federal opportunities for the public directory.
 *
 * Grants.gov's Search2 API is free and needs no key. The search answers with
 * real titles, numbers and close dates; the listing itself supplies the amount
 * and the applicant types, so the card can say who actually qualifies. Nothing
 * here is typed in by hand, and a hit that is a loan or a closed round is
 * dropped before it reaches a card.
 */
const GRANTS_GOV_SEARCH = "https://api.grants.gov/v1/api/search2";
const PREVIEW_FEDERAL_ROWS = 6;
const CACHE_MS = 15 * 60 * 1000;

type Cache = { rows: PreviewProgram[]; expiresAt: number };
let cache: Cache | null = null;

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
  if (/others?\s*\(see text field/i.test(notes)) return "Eligibility unclear — read the funder page";
  return `Open to ${named.slice(0, 2).join(" and ").toLowerCase()}.`;
}

function federalRegion(title: string, description: string, notes: string): PreviewRegion {
  return regionFromText(`${title} ${description} ${notes}`);
}

async function loadFederalRows(): Promise<PreviewProgram[]> {
  /**
   * Eligibility code 07 is "Small businesses" and funding category BC is
   * business and commerce. Without both, the closest deadlines are university
   * research centres and state agencies that a shop cannot apply to.
   */
  async function search(keyword: string) {
    const response = await fetch(GRANTS_GOV_SEARCH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        keyword,
        oppStatuses: "posted",
        sortBy: "closeDate|asc",
        eligibilities: "07",
        fundingCategories: "BC",
        rows: 40,
      }),
    });
    if (!response.ok) throw new Error(`Grants.gov answered ${response.status}.`);
    return parseGrantsGovSearchResponse(await response.json()).hits;
  }
  const first = await search("small business");
  const hits = first.length >= 4 ? first : [...first, ...(await search(""))];

  const open = hits.filter((hit) => {
    // Grants.gov dates are MM/DD/YYYY; daysUntil reads that form, not ISO.
    const close = String(hit["closeDate"] ?? "");
    const left = daysUntil(close);
    const title = String(hit["title"] ?? "");
    return left !== null && left >= 0 && !isOtherStateOnly(title, "");
  });

  const rows: PreviewProgram[] = [];
  for (const hit of open.slice(0, PREVIEW_FEDERAL_ROWS)) {
    const id = String(hit["id"] ?? "");
    if (!id) continue;
    const title = String(hit["title"] ?? "");
    let detail: Awaited<ReturnType<typeof federalOpportunityDetail>> | null = null;
    try {
      detail = await federalOpportunityDetail(id);
    } catch {
      detail = null;
    }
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
    const region = federalRegion(title, description, notes);
    rows.push({
      id: `federal-${id}`,
      title,
      funder_name: String(hit["agency"] ?? detail?.agencyName ?? "Federal agency"),
      funder: String(hit["agency"] ?? detail?.agencyName ?? "Federal agency"),
      amount_max: detail?.awardCeiling ?? null,
      close_date: close,
      is_rolling: false,
      states: region.scope === "nationwide" ? ["ALL"] : region.states,
      summary_text: description,
      deadline_text: detail?.responseDate ?? null,
      scope_stated: region.scope !== "unstated",
      origin: "federal",
      keywords: [],
      source_url: grantUrl(id),
      checked_on: localToday(),
      eligibility_line: eligibilitySentence(detail?.eligibility ?? [], notes),
      audience_note: /\bSBIR\b|\bSTTR\b|research|clinical trial/i.test(title)
        ? "Research and development program. A shop or salon usually cannot use this."
        : null,
      region,
      eligible_entity_types: detail?.eligibility ?? [],
      set_asides: setAsidesFromText(`${notes} ${description}`),
      match_required: detail?.costSharing ?? null,
      funding_form: /\breimburs/iu.test(`${description} ${notes}`) ? "reimbursement" : "unstated",
      documents: [],
      apply_url: detail?.assistUrl ?? null,
    });
  }
  return rows;
}

export const getLiveFederalPreview = createServerFn({ method: "GET" }).handler(async () => {
  if (cache && cache.expiresAt > Date.now()) return { rows: cache.rows };
  const rows = await loadFederalRows();
  cache = { rows, expiresAt: Date.now() + CACHE_MS };
  return { rows };
});
