import type { UnifiedGrant } from "@/lib/grants";
import { isFreeToEnter } from "@/lib/grants/feed-policy";
import {
  hasDeadlineDetail,
  resolveDeadlineDetail,
  type DeadlineDetail,
} from "@/lib/grants/deadline-detail";
import {
  hasFunderIdentity,
  resolveFunderIdentity,
  type FunderIdentity,
} from "@/lib/grants/funder-identity";
import type { OpportunityStatus } from "@/lib/grants/opportunity-status";

/**
 * Ranking for the public preview, which has no profile to personalise with.
 * A programme that states it is national applies to every visitor, so it leads;
 * a state-only programme is still shown, labelled, but never first for someone
 * who cannot apply to it. Picking a state raises that state's programmes above
 * national. A record that never states a geography is not "national" — a city
 * façade programme with no scope field is local — so it is labelled unstated and
 * never ranked as applying to everyone.
 */
export const PREVIEW_MICROGRANT_CEILING = 25_000;

export type PreviewScopeFields = {
  amount_max: number | null;
  close_date: string | null;
  states: readonly string[] | null;
  /** False when the record never stated a geography. */
  scope_stated?: boolean;
};

/** Where a program can be used. Never guess "nationwide" from a missing field. */
export type PreviewRegion = {
  scope: "nationwide" | "state" | "states" | "unstated";
  states: string[];
};

/** How the money reaches the winner, only when the record says so. */
export type FundingForm = "cash" | "reimbursement" | "unstated";

/** One published scoring criterion, with its weight when the funder states one. */
export type PreviewCriterion = {
  criterion: string;
  weightPercent?: number;
};

/** Clean saved or scanned criteria before they reach the public directory. */
export function normalizePreviewCriteria(value: unknown): PreviewCriterion[] {
  const source = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const criteria: PreviewCriterion[] = [];
  for (const item of source) {
    if (!item || typeof item !== "object") continue;
    const raw = item as { criterion?: unknown; weightPercent?: unknown };
    const criterion = String(raw.criterion ?? "")
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, 220);
    if (criterion.length < 3) continue;
    const key = criterion
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, " ")
      .trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const rawWeight =
      typeof raw.weightPercent === "number"
        ? raw.weightPercent
        : typeof raw.weightPercent === "string" && raw.weightPercent.trim()
          ? Number(raw.weightPercent)
          : NaN;
    const weight =
      Number.isFinite(rawWeight) && rawWeight > 0 && rawWeight <= 100
        ? Math.round(rawWeight * 10) / 10
        : undefined;
    criteria.push({ criterion, ...(weight !== undefined ? { weightPercent: weight } : {}) });
    if (criteria.length >= 30) break;
  }
  return criteria;
}

export type PreviewProgram = PreviewScopeFields & {
  id: string;
  title: string;
  funder_name: string | null;
  funder: string | null;
  is_rolling: boolean | null;
  summary_text: string | null;
  /** The funder's own wording when the row carries no machine-readable date. */
  deadline_text: string | null;
  /** Exact deadline time, time zone and stated repeat cycle; null when unstated. */
  deadline_detail?: DeadlineDetail | null;
  /** Who is behind the grant, the stated role and the kind of organization. */
  funder_identity?: FunderIdentity | null;
  /** A live directory row, or a curated national programme loaded on open. */
  origin?: "live" | "curated" | "federal";
  /** The program's own industry tags, so a trade word finds it. */
  keywords?: readonly string[];
  /** The funder's own page, so the founder can check the card. */
  source_url?: string | null;
  /** ISO date the row was last read against the funder's page. */
  checked_on?: string | null;
  /** One plain sentence: who this money is for. */
  eligibility_line?: string | null;
  /** Short sentence when the award is not for a single business. */
  audience_note?: string | null;
  /** Who may apply, in the funder's own categories. */
  eligible_entity_types?: readonly string[];
  /** Women-owned, veteran-owned and similar set-asides. */
  set_asides?: readonly string[];
  /** "all" when every set-aside is required, "any" for a union. */
  demographic_match?: "all" | "any";
  /** True when the funder requires the owner to put money in. */
  match_required?: boolean | null;
  /** Cash, reimbursement, or not stated. */
  funding_form?: FundingForm;
  /** Files the record says the founder must upload, read from its own words. */
  documents?: readonly string[];
  /** Published scoring criteria and weights, when the record states them. */
  rubric_criteria?: readonly PreviewCriterion[];
  /** Does the record ask for an EIN, rule it out, or stay silent? */
  ein_status?: "required" | "not_required" | "not_stated";
  /** Base facts the record names, in short plain labels. */
  info_needs?: readonly string[];
  /** The page where the application is filed, when the record has one. */
  review_reason?: string;
  apply_url?: string | null;
  /** Towns the program is limited to, when the record names them. */
  cities?: readonly string[];
  /** Counties the program is limited to, when the record names them. */
  counties?: readonly string[];
  /** Months of operation the funder requires, when the record states one. */
  minMonthsInBusiness?: number | null;
  /** Awards the funder states it will make, when the record names a count. */
  award_count?: number | null;
  /** Applicants or applications the funder reports, when it names a count. */
  applicant_count?: number | null;
  /** Structured hard eligibility limits read from the funder's own words. */
  minAge?: number | null;
  maxAge?: number | null;
  maxAnnualRevenue?: number | null;
  minEmployees?: number | null;
  maxEmployees?: number | null;
  maxYearsInBusiness?: number | null;
  eligible_industries?: readonly string[];
  excluded_industries?: readonly string[];
  required_licenses?: readonly string[];
  stage_tags?: readonly string[];
  /** The day the next application window opens, when the record states it. */
  openDate?: string | null;
  /** Open, closed, upcoming or unknown after the public verification check. */
  opportunity_status?: OpportunityStatus;
  /** True only for a confirmed open row with every verified fact. */
  opportunity_verified?: boolean;
  /** Facts this row is missing, when the status is unknown. */
  opportunity_missing?: readonly string[];
  /** Where the work must happen, with the states that are allowed. */
  region?: PreviewRegion;
  /** False when many programs share one application page, such as DoD topics. */
  dedupeByPage?: boolean;
};

function scopedStates(states: readonly string[] | null): readonly string[] {
  return (states ?? []).filter((code) => Boolean(code) && code.toUpperCase() !== "ALL");
}

/** "National", the state codes the programme is fenced to, or that it did not say. */
export function previewScopeLabel(states: readonly string[] | null, scopeStated = true): string {
  const scoped = scopedStates(states);
  if (scoped.length > 3) return `${scoped.slice(0, 3).join(", ")} +${scoped.length - 3} only`;
  if (scoped.length > 0) return `${scoped.join(", ")} only`;
  return scopeStated ? "National" : "Scope not stated";
}

export function previewScopeRank(row: PreviewScopeFields, activeState: string): number {
  if (row.scope_stated === false) return 0;
  const scoped = scopedStates(row.states);
  if (!scoped.length) return 2;
  const chosen = activeState.trim().toUpperCase();
  // A chosen state outranks every nationwide row, including one that states an
  // amount and a deadline: the visitor asked for their own programs first.
  if (chosen && chosen !== "ALL" && chosen !== "NATIONAL" && scoped.includes(chosen)) return 6;
  return 0;
}

/** The same small-grant tier the Copilot and registry search use. */
export function isMicrograntAmount(amount: number | null | undefined): boolean {
  return typeof amount === "number" && amount > 0 && amount <= PREVIEW_MICROGRANT_CEILING;
}

/**
 * A founder's preview is not an education directory. Internships, tuition
 * support, research fellowships and arts-only programs crowd out the business
 * programs a visitor can actually use, so they are kept out of this pool.
 */
const NON_BUSINESS_TITLE =
  /\b(?:students?|internships?|fellowships?|scholarships?|dissertations?|postdocs?|postdoctoral|teacher|teachers|educators?|classroom|curriculum|tuition|undergraduate|graduate student|phd|faculty|k-12|school district|youth|summer camp|arts?|museum|cultural|theat(?:er|re)|music|dance|humanities|librar(?:y|ies))\b/iu;

export function isBusinessPreviewProgram(row: {
  title: string;
  funder_name?: string | null;
  funder?: string | null;
}): boolean {
  // The funder matters as much as the title: "Partnership Support" from a state
  // arts commission is still an arts program, not a founder's grant.
  return !NON_BUSINESS_TITLE.test(`${row.title} ${row.funder_name ?? ""} ${row.funder ?? ""}`);
}

/**
 * A between-cycle record: a hand-checked state program whose funder has run a
 * round before but has not posted the next one, so the row carries no window
 * the preview can count on. It is not offered as open money, but it stays in
 * the search — a visitor typing "daycare" should see that Iowa's child care
 * programs exist and are between rounds instead of an empty panel.
 */
export function isBetweenCyclesProgram(row: PreviewProgram): boolean {
  return row.origin === "curated" && scopedStates(row.states).length > 0 && !hasPreviewFacts(row);
}

/**
 * A card is complete only when it states an amount and either a future close
 * date or a rolling window. Amount-only rows are used only to fill a short list.
 */
export function hasPreviewFacts(
  row: Pick<PreviewProgram, "amount_max" | "close_date" | "is_rolling">,
  today = new Date().toISOString().slice(0, 10),
): boolean {
  const amount = row.amount_max ?? 0;
  if (!(amount > 0)) return false;
  if (row.close_date) return row.close_date.slice(0, 10) >= today;
  return row.is_rolling === true;
}

export function previewWeight(row: PreviewScopeFields, activeState: string): number {
  const amount = row.amount_max ?? 0;
  return (amount > 0 ? 2 : 0) + (row.close_date ? 1 : 0) + previewScopeRank(row, activeState);
}

/** Registry and table text can carry HTML entities that must not reach a visitor. */
export function decodePreviewText(value: string): string {
  return value
    .replace(/&#(\d{2,6});/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]{2,6});/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/**
 * Curated programmes for the preview: non-dilutive, not closed, and not expired.
 *
 * `includeStateDirectories` adds a state's between-cycle programmes (only where
 * the programme is fenced to a state, so it can never lead for a visitor who
 * cannot apply). The live crawlers cover four states; these carry the rest of
 * the country until each state has its own parser, and each row says
 * "check current cycle" instead of inventing a deadline.
 */
export function curatedPreviewRows(
  registry: readonly UnifiedGrant[],
  today = new Date().toISOString().slice(0, 10),
  options: { includeStateDirectories?: boolean } = {},
): PreviewProgram[] {
  return registry.flatMap((grant) => {
    if (grant.requiresRepayment === true || grant.isDilutive === true) return [];
    // The public directory follows the same rule as the matched feed: a program
    // that charges an entry fee is not presented as free funding. It returns
    // only when the funder's own rules publish a hardship waiver.
    if (!isFreeToEnter(grant)) return [];
    if (grant.status === "closed" || grant.status === "archived") return [];
    // A program that opens later is not money a visitor can apply for today.
    // It stays on the deadline calendar and returns here on its opening day.
    if (
      grant.openDate &&
      /^\d{4}-\d{2}-\d{2}/u.test(grant.openDate) &&
      grant.openDate.slice(0, 10) > today
    ) {
      return [];
    }
    const amount = grant.awardCeiling ?? 0;
    const close = grant.closeDate ? grant.closeDate.slice(0, 10) : null;
    if (close && close < today) return [];
    // A city or county program is fenced to its state too: labelling the
    // Downtown Davenport grant "National" showed it to every visitor.
    const states =
      grant.geographicScope?.level === "state_specific" ||
      grant.geographicScope?.level === "local_county"
        ? (grant.geographicScope.allowedStates ?? [])
        : [];
    const stateDirectory = options.includeStateDirectories === true && states.length > 0;
    if (grant.directoryOnly === true && !stateDirectory) return [];
    if (!(amount > 0) && !stateDirectory) return [];
    const deadlineDetail = resolveDeadlineDetail({
      text: grant.deadline,
      closeDate: grant.closeDate ?? null,
      stored: grant.deadlineDetail,
      today,
    });
    const funderIdentity = resolveFunderIdentity({
      name: grant.funderName,
      text: [grant.summaryText ?? "", ...(grant.prerequisites ?? [])].filter(Boolean).join("\n"),
      funderType: grant.funderType,
      tier: grant.grantTier ?? (grant.poolTier === "foundation" ? "Foundation" : null),
      pageUrl: grant.sourceUrl,
      siteName: grant.funderName,
      stored: grant.funderIdentity,
    });
    return [
      {
        id: grant.id,
        title: decodePreviewText(grant.title),
        funder_name: grant.funderName,
        funder: grant.funderName,
        amount_max: amount,
        // A directory entry between cycles has no application deadline today.
        // Its stored date is the next program year, so the row keeps the date
        // in its text and does not present it as an open deadline.
        close_date: grant.directoryOnly === true ? null : close,
        is_rolling: grant.directoryOnly === true ? false : (grant.isRolling ?? false),
        states,
        summary_text: grant.summaryText ?? "",
        deadline_text: grant.deadline ?? null,
        deadline_detail: hasDeadlineDetail(deadlineDetail) ? deadlineDetail : null,
        funder_identity: hasFunderIdentity(funderIdentity) ? funderIdentity : null,
        scope_stated: grant.geographicScope !== undefined,
        origin: "curated" as const,
        keywords: grant.industryTags ?? [],
        demographic_match: grant.demographicMatch ?? "any",
        cities: grant.geographicScope?.allowedCities ?? [],
        counties: grant.geographicScope?.allowedCounties ?? [],
        minMonthsInBusiness: grant.minMonthsInBusiness ?? null,
        award_count: grant.awardCount ?? null,
        applicant_count: grant.historicalApplicantCount ?? null,
        openDate: grant.openDate ?? null,
      },
    ];
  });
}

/**
 * One programme can arrive twice: once from the live crawl and once from the
 * hand-checked registry ("Iowa Manufacturing 4.0" vs "Manufacturing 4.0").
 * Same id is an exact duplicate; a state-fenced live title that contains the
 * curated one means the live row wins, because it carries the crawled date.
 */
export function dedupePreviewRows<T extends PreviewProgram>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  const seenPages = new Set<string>();
  // The same funder page can arrive under two ids and two host spellings
  // (www.shophand.com and shophand.com). Normalize the page, not only the id.
  const pageKey = (row: PreviewProgram): string => {
    const raw = row.source_url ?? row.apply_url ?? "";
    if (!raw) return "";
    try {
      const url = new URL(raw);
      url.hash = "";
      url.search = "";
      const host = url.hostname.toLowerCase().replace(/^www\./u, "");
      const path = url.pathname.replace(/\/+$/u, "").toLowerCase();
      return `${host}${path}`;
    } catch {
      return "";
    }
  };
  const unique = rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    const page = row.dedupeByPage === false ? "" : pageKey(row);
    if (page && seenPages.has(page)) return false;
    if (page) seenPages.add(page);
    return true;
  });
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const liveTitles = unique
    .filter((row) => row.origin !== "curated")
    .map((row) => ({ states: row.states ?? [], key: normalize(row.title) }))
    .filter((row) => row.key.length >= 16);
  return unique.filter((row) => {
    if (row.origin !== "curated") return true;
    const key = normalize(row.title);
    if (key.length < 16) return true;
    const scope = row.states ?? [];
    return !liveTitles.some(
      (live) =>
        live.states.some((code) => scope.includes(code)) &&
        (key.includes(live.key) || live.key.includes(key)),
    );
  });
}

export function sortPreviewRows<T extends PreviewScopeFields>(
  rows: readonly T[],
  activeState: string,
): T[] {
  return [...rows].sort((a, b) => {
    const byWeight = previewWeight(b, activeState) - previewWeight(a, activeState);
    if (byWeight !== 0) return byWeight;
    return String(a.close_date ?? "").localeCompare(String(b.close_date ?? ""));
  });
}
