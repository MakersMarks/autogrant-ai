import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Search, X } from "lucide-react";
import {
  decodePreviewText,
  dedupePreviewRows,
  type PreviewProgram,
} from "../../lib/grants/preview-ranking";
import { snapshotCheckedDate } from "../../lib/grants/public-directory-snapshot";
import { isConfirmedOpenOpportunity } from "../../lib/grants/opportunity-status";
import { getLiveFederalPreview } from "../../lib/grants-gov/public-federal";
import { getPublicDirectory } from "../../lib/grants/public-directory.functions";
import { US_STATE_OPTIONS } from "../../lib/intake-choices";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { GrantSeasonNotice } from "@/components/marketing/GrantSeasonNotice";
import { supabase } from "@/integrations/supabase/client";
import { loadQuizAnswers } from "@/lib/quiz/storage";

import {
  applyFilters,
  businessFromInput,
  checkedLabel,
  closeLabel,
  scoringCriteriaSummary,
  documentsFor,
  eligibilityLine,
  fundingFormLabel,
  localToday,
  matchLabel,
  OTHER_BUSINESS_KEY,
  OTHER_BUSINESS_LABEL,
  PREVIEW_BUSINESSES,
  sortedBusinessOptions,
  previewHardFacts,
  previewHardLimitLabels,
  publishedAwardMaximum,
  regionLabel,
  restrictionLine,
  verifiedStates,
  type OwnerType,
  type PreviewBusiness,
} from "../../lib/grants/preview-fit";
import { previewReportedOdds } from "../../lib/grants/award-odds";
import {
  deadlineRepeatText,
  deadlineTimeText,
  hasDeadlineDetail,
  resolveDeadlineDetail,
} from "../../lib/grants/deadline-detail";
import {
  funderIdentityText,
  hasFunderIdentity,
  resolveGrantFunderIdentity,
} from "../../lib/grants/funder-identity";

/**
 * The public directory: real checked programs and live federal opportunities,
 * filtered by the business type and the state the visitor picks. A program is
 * offered as a match only when its applicant list includes a for-profit small
 * business and its trade is one the visitor can use. A program that is limited
 * to another place, or that is open but restricted, is separated and labelled.
 * No account is needed to look; an account is asked for to save, match or draft.
 */
type PreviewLoad = {
  rows: PreviewProgram[];
  federalFailed: boolean;
  directoryFailed: boolean;
  checkedDate: string;
};

type DodRow = {
  id: string;
  title: string;
  funder_name: string | null;
  funder: string | null;
  summary_text: string | null;
  deadline: string | null;
  award_ceiling: number | null;
  amount_max: number | null;
  close_date: string | null;
  is_rolling: boolean | null;
  eligible_states: string[] | null;
  geographic_scope: {
    allowedStates?: string[];
    allowedCities?: string[];
    allowedCounties?: string[];
  } | null;
  eligible_entity_types: string[] | null;
  demographic_set_asides: string[] | null;
  direct_apply_url: string | null;
  source_solicitation_url: string | null;
  last_synced_at: string | null;
  open_date: string | null;
  min_months_in_business: number | null;
};

function previewDeadlineDetail(grant: PreviewProgram, today: string) {
  return resolveDeadlineDetail({
    text: grant.deadline_text,
    closeDate: grant.close_date,
    stored: grant.deadline_detail,
    today,
  });
}

function previewFunderIdentity(grant: PreviewProgram) {
  return resolveGrantFunderIdentity(grant, { funderType: null, tier: null });
}

function dodRowToPreview(row: DodRow): PreviewProgram {
  const scope = row.geographic_scope ?? {};
  const states = row.eligible_states?.length ? row.eligible_states : (scope.allowedStates ?? []);
  const deadlineDetail = resolveDeadlineDetail({
    text: row.deadline,
    closeDate: row.close_date,
    today: localToday(),
  });
  const funderName = row.funder_name ?? row.funder ?? "U.S. Department of Defense";
  const funderIdentity = resolveGrantFunderIdentity(
    { funder: funderName },
    { funderType: "government", tier: "Federal", siteName: funderName },
  );
  return {
    id: row.id,
    title: row.title,
    funder_name: funderName,
    funder: row.funder ?? row.funder_name ?? "U.S. Department of Defense",
    funder_identity: hasFunderIdentity(funderIdentity) ? funderIdentity : null,
    is_rolling: row.is_rolling,
    summary_text: row.summary_text,
    deadline_text: row.deadline,
    deadline_detail: hasDeadlineDetail(deadlineDetail) ? deadlineDetail : null,
    amount_max: row.award_ceiling ?? row.amount_max ?? null,
    close_date: row.close_date,
    states,
    scope_stated: Boolean(row.geographic_scope || row.eligible_states?.length),
    origin: "live",
    source_url: row.source_solicitation_url ?? row.direct_apply_url,
    checked_on: row.last_synced_at,
    ...(row.eligible_entity_types ? { eligible_entity_types: row.eligible_entity_types } : {}),
    ...(row.demographic_set_asides ? { set_asides: row.demographic_set_asides } : {}),
    apply_url: row.direct_apply_url,
    ...(scope.allowedCities ? { cities: scope.allowedCities } : {}),
    ...(scope.allowedCounties ? { counties: scope.allowedCounties } : {}),
    minMonthsInBusiness: row.min_months_in_business,
    openDate: row.open_date,
    region: { scope: states.length ? "state" : "nationwide", states },
    // Every DoD topic shares its release page, so the page is not a duplicate key.
    dedupeByPage: false,
  };
}

async function loadDodPreview(): Promise<PreviewProgram[]> {
  // The table has no index on source_system, so a filter on it scans 31k rows
  // and times out. The DoD ids share a prefix on the primary key, and that
  // range uses the index.
  const { data, error } = await supabase
    .from("site_grants")
    .select("*")
    .gte("id", "dod-sbir-")
    .lt("id", "dod-sbir.")
    .eq("status", "open")
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => dodRowToPreview(row as unknown as DodRow));
}

async function readPool(
  loadFederal: () => Promise<PreviewProgram[]>,
  loadDod: () => Promise<PreviewProgram[]>,
  loadDirectory: () => Promise<{ rows: PreviewProgram[]; checkedDate: string }>,
): Promise<PreviewLoad> {
  const [federalResult, directoryResult, dodResult] = await Promise.allSettled([
    loadFederal(),
    loadDirectory(),
    loadDod(),
  ]);
  const directoryValue = directoryResult.status === "fulfilled" ? directoryResult.value : null;
  // The server function can resolve with no value after an edge error; treat
  // that the same as a failed read instead of rendering "0 of 0 programs".
  const directoryOk = Boolean(directoryValue && Array.isArray(directoryValue.rows));
  const directoryRows = directoryOk && directoryValue ? directoryValue.rows : [];
  const checkedDate =
    directoryOk && directoryValue?.checkedDate ? directoryValue.checkedDate : snapshotCheckedDate();
  const federal =
    federalResult.status === "fulfilled" && Array.isArray(federalResult.value)
      ? federalResult.value
      : [];
  const dod =
    dodResult.status === "fulfilled" && Array.isArray(dodResult.value) ? dodResult.value : [];
  return {
    rows: dedupePreviewRows([...federal, ...dod, ...directoryRows]),
    federalFailed: federalResult.status === "rejected",
    directoryFailed: !directoryOk,
    checkedDate,
  };
}

function businessLabel(business: PreviewBusiness): string {
  return business.label;
}

function matchesText(grant: PreviewProgram, needle: string): boolean {
  if (!needle) return true;
  return `${grant.title} ${grant.summary_text ?? ""} ${grant.funder_name ?? ""} ${(
    grant.keywords ?? []
  ).join(" ")}`
    .toLowerCase()
    .includes(needle);
}

/** Words a founder types that the checked rows describe in another way. */
const SEARCH_SYNONYMS: Record<string, readonly string[]> = {
  dryer: ["salon", "equipment", "laundry", "laundromat"],
  chair: ["salon", "barber", "equipment"],
  chairs: ["salon", "barber", "equipment"],
  towels: ["salon", "equipment", "laundry"],
  towel: ["salon", "equipment", "laundry"],
};

/** A pick carried in the link, so the quiz can open the same business and state. */
function pickFromLink(key: "business" | "state", allowed: readonly string[], fallback: string) {
  if (typeof window === "undefined") return fallback;
  const value = new URLSearchParams(window.location.search).get(key);
  if (!value) return fallback;
  return allowed.includes(value) ? value : fallback;
}

/** The trade typed on the quiz, carried in the link for the "Other" pick. */
function businessTextFromLink(): string {
  if (typeof window === "undefined") return "";
  return (new URLSearchParams(window.location.search).get("businessText") ?? "").slice(0, 80);
}

export function PublicGrantsPreview({
  onClose,
  onSignIn,
}: {
  onClose: () => void;
  onSignIn: () => void;
}) {
  const [rows, setRows] = useState<PreviewProgram[] | null>(null);
  const [load, setLoad] = useState<PreviewLoad | null>(null);
  const [checkedDate, setCheckedDate] = useState(snapshotCheckedDate);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  /** True when a typed word matches no program, so the field shakes once. */
  const [noMatchShake, setNoMatchShake] = useState(false);
  const [businessKey, setBusinessKey] = useState(() =>
    pickFromLink(
      "business",
      [...PREVIEW_BUSINESSES.map((type) => type.key), OTHER_BUSINESS_KEY],
      "salon",
    ),
  );
  const [businessDescription, setBusinessDescription] = useState(businessTextFromLink);
  const [state, setState] = useState(() =>
    pickFromLink(
      "state",
      US_STATE_OPTIONS.map(([code]) => code),
      "all",
    ),
  );
  const [owner, setOwner] = useState<OwnerType>("any");
  const [matchRequired, setMatchRequired] = useState<"any" | "required" | "none">("any");
  const [fundingForm, setFundingForm] = useState<"any" | "cash" | "reimbursement">("any");
  const [closesThisMonth, setClosesThisMonth] = useState(false);
  const [sort, setSort] = useState<"closing" | "amount">("closing");
  const [microOnly, setMicroOnly] = useState(false);
  const [showHard, setShowHard] = useState(false);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, true, onClose);
  const loadFederal = useServerFn(getLiveFederalPreview);
  const loadDirectory = useServerFn(getPublicDirectory);
  const business = businessFromInput(businessKey, businessDescription);
  const businessOptions = useMemo(() => sortedBusinessOptions(), []);
  const quizFacts = useMemo(
    () => previewHardFacts(typeof window === "undefined" ? {} : loadQuizAnswers()),
    [],
  );
  const today = localToday();

  useEffect(() => {
    let active = true;
    setError("");
    readPool(
      async () => (await loadFederal()).rows,
      loadDodPreview,
      () => loadDirectory(),
    )
      .then((result) => {
        if (!active) return;
        setLoad(result);
        setCheckedDate(result.checkedDate);
        setRows(result.rows);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setLoad(null);
        setError(cause instanceof Error ? cause.message : "Could not read the directory.");
        setRows([]);
      });
    return () => {
      active = false;
    };
  }, [loadFederal, loadDirectory, reloadCount]);

  const reload = () => {
    setRows(null);
    setError("");
    setLoad(null);
    setReloadCount((count) => count + 1);
  };

  const availableRows = useMemo(
    () =>
      (rows ?? []).filter(
        (row) => row.opportunity_status === undefined || isConfirmedOpenOpportunity(row),
      ),
    [rows],
  );

  const searched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const synonyms = Object.entries(SEARCH_SYNONYMS)
      .filter(([word]) => needle.includes(word))
      .flatMap(([, values]) => values);
    const needles = [needle, ...synonyms].filter(Boolean);
    const base = availableRows.filter(
      (row) => needles.length === 0 || needles.some((value) => matchesText(row, value)),
    );
    return microOnly
      ? base.filter((row) => (row.amount_max ?? 0) > 0 && (row.amount_max ?? 0) <= 25_000)
      : base;
  }, [availableRows, query, microOnly]);

  const filtered = useMemo(
    () =>
      applyFilters(searched, {
        ...quizFacts,
        business,
        state,
        owner,
        matchRequired,
        closesThisMonth,
        fundingForm,
        sort,
        today,
      }),
    [
      searched,
      quizFacts,
      business,
      state,
      owner,
      matchRequired,
      closesThisMonth,
      fundingForm,
      sort,
      today,
    ],
  );

  useEffect(() => {
    const needle = query.trim();
    if (needle.length < 2 || filtered.matches.length + filtered.hard.length > 0) return;
    const timer = window.setTimeout(() => {
      setNoMatchShake(true);
      window.setTimeout(() => setNoMatchShake(false), 450);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query, filtered.matches.length, filtered.hard.length]);

  const checkedStates = useMemo(() => verifiedStates(availableRows), [availableRows]);
  const stateName = (code: string) =>
    US_STATE_OPTIONS.find(([value]) => value === code)?.[1] ?? code;
  const stateUnverified = state !== "all" && !checkedStates.has(state);
  const total = rows === null ? 0 : availableRows.length;
  const directoryFailed = Boolean(error) || Boolean(load?.directoryFailed);
  const shownCount = filtered.matches.length + filtered.hard.length;
  /** A typed word with no result is an error state, not an empty page. */
  const noMatch = query.trim().length >= 2 && shownCount === 0;
  const award = publishedAwardMaximum(filtered.matches);
  const shown = filtered.matches.slice(0, 12);
  const hardShown = filtered.hard.slice(0, 6);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-title"
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-stretch justify-center overscroll-contain bg-forest/60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#C59B27] sm:items-start sm:overflow-y-auto sm:p-8"
    >
      <div className="flex h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:h-[92vh] sm:max-h-[92vh] sm:rounded-2xl sm:border sm:border-forest/10 lg:max-w-5xl">
        {/* On a phone every fixed row steals height from the program list, so
            the title row, the filters and the footer each stay as short as they
            can and the list keeps the rest. */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b-2 border-brass bg-forest px-4 py-2.5 text-white sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2
              id="preview-title"
              className="font-headline text-lg font-semibold leading-tight text-white sm:text-2xl"
            >
              Live grant directory
            </h2>
            <p className="mt-1 hidden text-sm text-white/80 sm:block">
              Checked programs and live federal grants. Pick your business type and state. A program
              is a match only when a business like yours may apply. An account is needed only to
              save, match or draft.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="inline-grid h-11 w-11 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/10"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="grid max-h-[32dvh] shrink-0 grid-cols-3 gap-2 overflow-y-auto overscroll-contain border-b border-forest/10 bg-paper px-3 py-2 sm:grid-cols-3 sm:px-6 sm:py-3 md:max-h-none md:overflow-visible lg:grid-cols-5">
          <label className="min-w-0 space-y-0.5 text-xs sm:space-y-1">
            <span className="hidden font-medium text-slate-700 sm:block">Business type</span>
            <select
              aria-label="Business type"
              value={businessKey}
              onChange={(event) => setBusinessKey(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:border-forest sm:text-sm"
            >
              {businessOptions.map((type) => (
                <option key={type.key} value={type.key}>
                  {type.label}
                </option>
              ))}
              <option value={OTHER_BUSINESS_KEY}>{OTHER_BUSINESS_LABEL}</option>
            </select>
          </label>
          {businessKey === OTHER_BUSINESS_KEY && (
            <label className="min-w-0 space-y-0.5 text-xs sm:space-y-1">
              <span className="hidden font-medium text-slate-700 sm:block">
                Your business, in your own words
              </span>
              <input
                type="text"
                aria-label="Your business, in your own words"
                value={businessDescription}
                maxLength={80}
                onChange={(event) => setBusinessDescription(event.target.value)}
                placeholder="e.g. mobile dog grooming or HVAC repair"
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:border-forest sm:text-sm"
              />
            </label>
          )}
          <label className="min-w-0 space-y-0.5 text-xs sm:space-y-1">
            <span className="hidden font-medium text-slate-700 sm:block">State</span>
            <select
              aria-label="Filter grants by state"
              value={state}
              onChange={(event) => setState(event.target.value)}
              className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:border-forest sm:text-sm"
            >
              <option value="all">All states</option>
              {US_STATE_OPTIONS.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setShowMoreFilters((value) => !value)}
            aria-expanded={showMoreFilters}
            aria-controls="preview-more-filters"
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 md:hidden"
          >
            {showMoreFilters ? "Fewer filters" : "More filters"}
          </button>
          <div
            id="preview-more-filters"
            className={`${showMoreFilters ? "col-span-3 grid grid-cols-2 gap-2" : "hidden"} md:contents`}
          >
            <label className="space-y-1 text-xs">
              <span className="block font-medium text-slate-700">Search</span>
              <span className={`relative block ${noMatchShake ? "ag-shake" : ""}`}>
                <Search
                  className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-500"
                  aria-hidden
                />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="salon, bakery, equipment…"
                  aria-label="Search grants by trade or keyword"
                  aria-invalid={noMatch || undefined}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-11 text-base text-slate-900 focus-visible:border-forest sm:text-sm"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                    className="ag-dissolve absolute right-0 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-800"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </span>
              {noMatch && (
                <span role="status" className="mt-1 block text-[11px] font-medium text-red-700">
                  No checked program matches that word.
                </span>
              )}
            </label>
            <label className="space-y-1 text-xs">
              <span className="block font-medium text-slate-700">Match</span>
              <select
                aria-label="Match required"
                value={matchRequired}
                onChange={(event) =>
                  setMatchRequired(event.target.value as "any" | "required" | "none")
                }
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:border-forest sm:text-sm"
              >
                <option value="any">Any match rule</option>
                <option value="required">Match required</option>
                <option value="none">No match required</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="block font-medium text-slate-700">Owner</span>
              <select
                aria-label="Owner type"
                value={owner}
                onChange={(event) => setOwner(event.target.value as OwnerType)}
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:border-forest sm:text-sm"
              >
                <option value="any">Any owner</option>
                <option value="woman">Woman-owned</option>
                <option value="veteran">Veteran-owned</option>
                <option value="minority">Minority-owned</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="block font-medium text-slate-700">Money form</span>
              <select
                aria-label="Funding form"
                value={fundingForm}
                onChange={(event) =>
                  setFundingForm(event.target.value as "any" | "cash" | "reimbursement")
                }
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:border-forest sm:text-sm"
              >
                <option value="any">Any form</option>
                <option value="cash">Cash</option>
                <option value="reimbursement">Reimbursement</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="block font-medium text-slate-700">Sort by</span>
              <select
                aria-label="Sort programs"
                value={sort}
                onChange={(event) => setSort(event.target.value as "closing" | "amount")}
                className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:border-forest sm:text-sm"
              >
                <option value="closing">Closing date</option>
                <option value="amount">Largest amount</option>
              </select>
            </label>
            <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3">
              <button
                type="button"
                aria-pressed={closesThisMonth}
                onClick={() => setClosesThisMonth((value) => !value)}
                className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold ${
                  closesThisMonth
                    ? "border-forest bg-forest text-white"
                    : "border-forest/15 bg-white text-forest"
                }`}
              >
                Closes this month
              </button>
              <button
                type="button"
                aria-pressed={microOnly}
                onClick={() => setMicroOnly((value) => !value)}
                className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold ${
                  microOnly
                    ? "border-forest bg-forest text-white"
                    : "border-forest/15 bg-white text-forest"
                }`}
              >
                Microgrants ≤ $25k
              </button>
              <button
                type="button"
                onClick={() => {
                  setBusinessKey("salon");
                  setState("all");
                  setOwner("any");
                  setMatchRequired("any");
                  setFundingForm("any");
                  setClosesThisMonth(false);
                  setMicroOnly(false);
                  setQuery("");
                }}
                className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
        {showMoreFilters && (
          <button
            type="button"
            onClick={() => setShowMoreFilters(false)}
            className="min-h-11 w-full shrink-0 border-b border-forest/10 bg-forest px-3 py-2 text-sm font-semibold text-white md:hidden"
          >
            Show results
          </button>
        )}

        <div
          className={`${showMoreFilters ? "hidden sm:block" : ""} shrink-0 space-y-1 border-b border-forest/10 bg-white px-3 py-1.5 text-xs text-slate-600 sm:px-6 sm:py-2`}
        >
          <p role="status" className="line-clamp-2 sm:line-clamp-none">
            <span className="sm:hidden">
              {rows === null
                ? "Loading programs…"
                : total === 0 && directoryFailed
                  ? "The checked directory could not be read just now."
                  : `${shownCount} of ${total} programs match.`}
            </span>
            <span className="hidden sm:inline">
              {rows === null
                ? "Loading programs…"
                : total === 0 && directoryFailed
                  ? "The checked directory could not be read just now."
                  : `${shownCount} of ${total} programs match your filters. ${filtered.matches.length} are open to a ${businessLabel(
                      business,
                    ).toLowerCase()}${state === "all" ? " across all states" : ` in ${stateName(state)}`}.`}
            </span>
            {load?.federalFailed
              ? " The federal preview could not be read just now, so the federal rows are missing."
              : ""}
          </p>
          {rows !== null && filtered.matches.length > 0 && (
            <p className="hidden sm:block">
              {award.count
                ? `Of the open programs, ${award.count} publish a maximum award; the largest is $${award.largest?.toLocaleString("en-US")}.`
                : "None of the open programs publish a maximum award."}
            </p>
          )}
          <p className="hidden sm:block">{`Directory checked ${checkedLabel(checkedDate).replace("Checked ", "")}. Dates are shown as your own calendar dates.`}</p>
          {stateUnverified && (
            <p className="font-medium text-amber-800">
              {`We have not verified ${stateName(state)} yet. The nationwide programs below are open to you; local ${stateName(
                state,
              )} programs are not in our checked list.`}
            </p>
          )}
          {directoryFailed && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 font-medium text-amber-800"
            >
              <span>
                {error
                  ? `The directory could not be read just now (${error}).`
                  : "The checked directory could not be read just now."}
              </span>
              <button
                type="button"
                onClick={reload}
                className="inline-flex min-h-11 items-center rounded-lg border border-amber-700 bg-white px-3 text-sm font-semibold text-amber-900 transition hover:bg-amber-100"
              >
                Try again
              </button>
            </div>
          )}
        </div>

        <div className="min-h-[40dvh] flex-1 overflow-y-auto overscroll-contain md:min-h-0">
          <div id="preview-programs">
            <div className="border-b border-brass/25 px-4 py-3 sm:px-6">
              <GrantSeasonNotice compact />
            </div>
            {rows === null && <p className="p-6 text-sm text-slate-600">Loading open programs…</p>}
            {rows !== null && shown.length === 0 && (
              <div className="p-6 text-sm text-slate-600">
                {availableRows.length === 0 ? (
                  <p>
                    {directoryFailed
                      ? "The checked directory could not be read just now. Use Try again above."
                      : "No checked programs are loaded right now. Try again later, or take the quiz to see more matches."}
                  </p>
                ) : (
                  <p>
                    {`No checked program matches a ${businessLabel(business).toLowerCase()} in ${
                      state === "all" ? "the current list" : stateName(state)
                    }. Try another business type or state, or clear a filter. We only list programs open to a business like yours. Winning is still competitive.`}
                  </p>
                )}
              </div>
            )}
            {shown.map((grant) => {
              const scoringCriteria = scoringCriteriaSummary(grant);
              const limitLabels = previewHardLimitLabels(grant);
              const awardOdds = previewReportedOdds(grant);
              const deadlineDetail = previewDeadlineDetail(grant, today);
              const funderIdentity = previewFunderIdentity(grant);
              const deadlineTime = deadlineTimeText(deadlineDetail);
              const deadlineRepeat = deadlineRepeatText(deadlineDetail);
              const closingText = closeLabel(
                grant.close_date,
                today,
                grant.is_rolling === true,
                deadlineDetail,
              );
              const showDeadlineTime = Boolean(
                deadlineTime && !closingText.includes(deadlineDetail.time ?? "__no_time__"),
              );
              return (
                <article key={grant.id} className="border-b border-slate-100 px-4 py-4 sm:px-6">
                  <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold leading-snug text-slate-900">
                        {decodePreviewText(grant.title)}
                      </h3>
                      <p className="mt-1 text-xs text-slate-600">
                        {funderIdentityText(funderIdentity) ||
                          grant.funder_name ||
                          "Funder listed on the record"}{" "}
                        · {regionLabel(grant)}
                      </p>
                      <p className="mt-1 text-xs font-medium text-slate-700">
                        {eligibilityLine(grant)}
                      </p>
                      {restrictionLine(grant) && (
                        <p className="mt-1 text-xs font-semibold text-amber-800">
                          {restrictionLine(grant)}
                        </p>
                      )}
                      {grant.audience_note && (
                        <p className="mt-1 text-xs text-slate-600">{grant.audience_note}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-left sm:max-w-[15rem] sm:text-right">
                      <p className="inline-flex rounded-full bg-brass-soft px-2.5 py-1 text-xs font-semibold text-brass-ink">
                        {grant.amount_max && grant.amount_max > 0
                          ? `Up to $${grant.amount_max.toLocaleString("en-US")}`
                          : "Amount not listed"}
                      </p>
                      <p className="text-xs text-slate-600">{closingText}</p>
                    </div>
                  </div>
                  <dl className="mt-2 grid gap-1 text-[11px] text-slate-600 sm:grid-cols-2">
                    <div>
                      <dt className="inline font-semibold text-slate-700">Match: </dt>
                      <dd className="inline">{matchLabel(grant).replace(/^Match: /u, "")}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold text-slate-700">Money: </dt>
                      <dd className="inline">{fundingFormLabel(grant)}</dd>
                    </div>
                    {showDeadlineTime && (
                      <div>
                        <dt className="inline font-semibold text-slate-700">Deadline time: </dt>
                        <dd className="inline">{deadlineTime}</dd>
                      </div>
                    )}
                    {deadlineRepeat && (
                      <div className="sm:col-span-2">
                        <dt className="inline font-semibold text-slate-700">Repeat dates: </dt>
                        <dd className="inline">{deadlineRepeat}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="inline font-semibold text-slate-700">Files to upload: </dt>
                      <dd className="inline">
                        {documentsFor(grant).length
                          ? documentsFor(grant).join(" · ")
                          : "Not listed — check the funder page"}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="inline font-semibold text-slate-700">Scoring criteria: </dt>
                      <dd className="inline">{scoringCriteria}</dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="inline font-semibold text-slate-700">Awards and odds: </dt>
                      <dd className="inline">
                        {awardOdds.awardLabel} · {awardOdds.oddsLabel}
                      </dd>
                    </div>
                    {limitLabels.length > 0 && (
                      <div className="sm:col-span-2">
                        <dt className="inline font-semibold text-slate-700">
                          Eligibility limits:{" "}
                        </dt>
                        <dd className="inline">{limitLabels.join(" · ")}</dd>
                      </div>
                    )}
                    {grant.info_needs && grant.info_needs.length > 0 && (
                      <div className="sm:col-span-2">
                        <dt className="inline font-semibold text-slate-700">Info they ask for: </dt>
                        <dd className="inline">{grant.info_needs.join(" · ")}</dd>
                      </div>
                    )}
                  </dl>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                    {grant.source_url && (
                      <a
                        href={grant.source_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex min-h-11 items-center font-medium text-forest underline decoration-brass decoration-2 underline-offset-2 hover:text-brass-ink sm:min-h-0"
                      >
                        Program page
                      </a>
                    )}
                    {grant.apply_url && (
                      <a
                        href={grant.apply_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex min-h-11 items-center font-medium text-forest underline decoration-brass decoration-2 underline-offset-2 hover:text-brass-ink sm:min-h-0"
                      >
                        Apply page
                      </a>
                    )}
                    <span className="text-slate-600">{checkedLabel(grant.checked_on)}</span>
                  </div>
                </article>
              );
            })}

            {filtered.hard.length > 0 && (
              <div className="border-t border-amber-200 bg-amber-50/60 px-4 py-3 sm:px-6">
                <button
                  type="button"
                  onClick={() => setShowHard((value) => !value)}
                  className="inline-flex min-h-11 items-center text-left text-sm font-semibold text-amber-900 underline"
                >
                  {`Open to you, but hard to win (${filtered.hard.length})`}
                  {showHard ? " — hide" : ""}
                </button>
                <p className="mt-1 text-[11px] text-amber-900">
                  These pass the business test but are restricted, or their place is not stated. We
                  do not put them in your match list.
                </p>
                {showHard &&
                  hardShown.map((grant) => {
                    const hardDetail = previewDeadlineDetail(grant, today);
                    const hardFunder = previewFunderIdentity(grant);
                    const hardTime = deadlineTimeText(hardDetail);
                    const hardRepeat = deadlineRepeatText(hardDetail);
                    const hardClosing = closeLabel(
                      grant.close_date,
                      today,
                      grant.is_rolling === true,
                      hardDetail,
                    );
                    const showHardTime = Boolean(
                      hardTime && !hardClosing.includes(hardDetail.time ?? "__no_time__"),
                    );
                    return (
                      <div key={grant.id} className="mt-3 border-t border-amber-200 pt-2">
                        <p className="text-xs font-semibold text-slate-900">
                          {decodePreviewText(grant.title)}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {funderIdentityText(hardFunder)}
                          {funderIdentityText(hardFunder) ? " · " : ""}
                          {regionLabel(grant)} · {hardClosing} ·{" "}
                          {restrictionLine(grant) ?? eligibilityLine(grant)}
                        </p>
                        {(showHardTime || hardRepeat) && (
                          <p className="text-[11px] text-slate-600">
                            {[
                              showHardTime && hardTime ? `Deadline time: ${hardTime}` : "",
                              hardRepeat ?? "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                        {grant.source_url && (
                          <a
                            href={grant.source_url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="inline-flex min-h-11 items-center text-xs font-medium text-forest underline decoration-brass decoration-2 underline-offset-2 hover:text-brass-ink"
                          >
                            Read the funder page
                          </a>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
        {/* The count is already in the status row above, so on a phone this bar
            keeps one short button and gives the list the rest of the screen. */}
        <div className="flex shrink-0 flex-col gap-2 border-t border-forest/10 bg-paper p-2.5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <p className="hidden min-w-0 flex-1 text-xs text-slate-600 sm:block">
            {rows === null
              ? "Preview only."
              : total === 0 && load?.directoryFailed
                ? "The checked directory could not be read just now."
                : `${shownCount} of ${total} programs match your filters.`}{" "}
            Matching, saving and proposal drafting need an account.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-forest px-4 py-2 text-sm font-bold text-white transition hover:bg-forest-hover sm:shrink-0 sm:whitespace-nowrap sm:px-5 sm:py-2.5"
          >
            Save and draft with an account
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
