import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Search, X } from "lucide-react";
import {
  decodePreviewText,
  dedupePreviewRows,
  hasPreviewFacts,
  isBetweenCyclesProgram,
  isBusinessPreviewProgram,
  isMicrograntAmount,
  previewScopeLabel,
  sortPreviewRows,
  type PreviewProgram,
} from "../../lib/grants/preview-ranking";
import { directoryPreviewPrograms, directoryUpdatedAt } from "../../lib/grants/directory";
import { getLiveFederalPreview } from "../../lib/grants-gov/public-federal";
import { getPublicStarterPack, type PublicPackItem } from "../../lib/prices/public-pack.functions";
import { businessTypeFor, pickGrantsForBusiness, TRY_BUSINESSES } from "../../lib/marketing/try-business";
import { PRICING, priceSummary } from "../../lib/pricing";
import { packTotalText } from "../../lib/prices/price-table";

/**
 * A visitor who will never make an account still needs to see that the
 * directory is real. This panel reads a small file the nightly crawlers refresh
 * (plus the hand-checked registry), never the full `site_grants` table, so it
 * opens in about a second. Open programs that state an amount and a usable
 * deadline come first; internships, tuition support and arts-only programs stay
 * out of a founder's results. A between-cycle program keeps its funder's own
 * wording rather than an invented deadline. Matching, saving and drafting need
 * an account, which is what the sign-in button offers.
 */
type PreviewGrant = PreviewProgram;

function formatUpdated(iso: string | null): string {
  if (!iso) return "";
  // A checked date has no time. Parsing "2026-12-09" as UTC shows the day
  // before for anyone west of Greenwich, so a date-only value is read locally.
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/u.test(iso) ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

type PreviewLoad = {
  rows: PreviewGrant[];
  updatedAt: string | null;
  /** Grants.gov did not answer, so only the checked file is shown. */
  federalFailed: boolean;
};

function closeLabel(grant: PreviewGrant): string {
  // A stated date wins over a rolling flag: a crawler can set both, and the
  // date is the more useful fact for someone deciding whether to apply.
  if (grant.is_rolling && !grant.close_date) return "Rolling applications";
  if (!grant.close_date) return grant.deadline_text || "Rolling · check current cycle";
  // Live rows carry a full timestamp; curated rows carry YYYY-MM-DD.
  const close = new Date(
    grant.close_date.length > 10 ? grant.close_date : `${grant.close_date}T00:00:00Z`,
  );
  if (Number.isNaN(close.getTime())) return "Rolling · check current cycle";
  const today = new Date();
  const days = Math.round(
    (Date.UTC(close.getUTCFullYear(), close.getUTCMonth(), close.getUTCDate()) -
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) /
      86_400_000,
  );
  if (days < 0) return "Check current cycle";
  if (days === 0) return "Closes today";
  return `Closes in ${days} day${days === 1 ? "" : "s"}`;
}

function amountLabel(amount: number | null): string {
  return amount && amount > 0 ? `Up to $${amount.toLocaleString("en-US")}` : "Amount not listed";
}

/**
 * The checked directory, the same file the signed-in feed reads. Curated rows
 * carry a source link, the date they were read and a plain line about who
 * qualifies, so the card itself answers "can I apply?"
 */
async function readCurated(): Promise<PreviewGrant[]> {
  return directoryPreviewPrograms();
}

/**
 * The discovery crawl stamps every web result "national", including a city
 * façade program whose own funder is "City of Madison, WI". Until that ingest
 * records the real scope, a named city or state in the row is treated as local
 * rather than repeating the claim to every visitor.
 */
const STATE_CODES =
  "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";
const CITY_OR_STATE_HINT = new RegExp(
  `\\b(?:city|town|village|county|borough|township) of\\b|,\\s*(?:${STATE_CODES})\\b`,
  "i",
);

function liveScope(row: PreviewGrant): Pick<PreviewGrant, "scope_stated" | "title"> {
  const text = `${row.title} ${row.funder_name ?? ""} ${row.funder ?? ""}`;
  return {
    title: decodePreviewText(row.title),
    scope_stated:
      (row.states ?? []).some((code) => code !== "ALL") || !CITY_OR_STATE_HINT.test(text),
  };
}

/**
 * The checked file plus live federal opportunities. If Grants.gov does not
 * answer, the checked file still opens; the panel says the federal list is
 * missing rather than pretending the directory is empty.
 */
async function readPool(loadFederal: () => Promise<PreviewGrant[]>): Promise<PreviewLoad> {
  const [federalResult, curatedResult] = await Promise.allSettled([loadFederal(), readCurated()]);
  const curated = curatedResult.status === "fulfilled" ? curatedResult.value : [];
  const federal =
    federalResult.status === "fulfilled"
      ? federalResult.value.map((row) => ({ ...row, ...liveScope(row) }))
      : [];
  return {
    rows: dedupePreviewRows([...federal, ...curated]),
    updatedAt: directoryUpdatedAt,
    federalFailed: federalResult.status === "rejected",
  };
}

/** Business programs with an amount and a real window first; amount-only rows fill a short list. */
function usablePreviewRows(rows: readonly PreviewGrant[]): PreviewGrant[] {
  const relevant = rows.filter((row) => isBusinessPreviewProgram(row));
  const complete = relevant.filter((row) => hasPreviewFacts(row));
  // A live federal listing can be open without a stated ceiling; it is still
  // real money with a close date, so it stays in the panel.
  const federal = relevant.filter((row) => row.origin === "federal");
  if (complete.length >= 9) return dedupePreviewRows([...federal, ...complete]);
  const filler = relevant.filter(
    (row) => !complete.includes(row) && !isBetweenCyclesProgram(row) && (row.amount_max ?? 0) > 0,
  );
  return [...complete, ...filler];
}

/**
 * Programs their funders have run before and will likely run again, but with no
 * next round posted. They never pad the open list; they are searched instead, so
 * a trade word such as "daycare" answers with the real programs and says to
 * check the next round rather than showing nothing.
 */
function betweenCyclePreviewRows(rows: readonly PreviewGrant[]): PreviewGrant[] {
  return rows.filter((row) => isBusinessPreviewProgram(row) && isBetweenCyclesProgram(row));
}

export function PublicGrantsPreview({
  onClose,
  onSignIn,
}: {
  onClose: () => void;
  onSignIn: () => void;
}) {
  const [grants, setGrants] = useState<PreviewGrant[] | null>(null);
  const [betweenCycle, setBetweenCycle] = useState<PreviewGrant[]>([]);
  const [load, setLoad] = useState<PreviewLoad | null>(null);
  const [stateCount, setStateCount] = useState(0);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [microOnly, setMicroOnly] = useState(false);
  const [businessKey, setBusinessKey] = useState("salon");
  const [pack, setPack] = useState<PublicPackItem[] | null>(null);
  const [packNote, setPackNote] = useState("");
  const loadFederal = useServerFn(getLiveFederalPreview);
  const loadPack = useServerFn(getPublicStarterPack);
  const business = businessTypeFor(businessKey);
  const packIndustry = business.packIndustry || "salon";

  useEffect(() => {
    let active = true;
    readPool(async () => (await loadFederal()).rows)
      .then((result) => {
        if (!active) return;
        const rows = usablePreviewRows(result.rows);
        const watch = betweenCyclePreviewRows(result.rows);
        const codes = new Set<string>();
        for (const row of [...rows, ...watch]) {
          for (const code of row.states ?? []) if (code !== "ALL") codes.add(code);
        }
        setStateCount(codes.size);
        setLoad(result);
        setGrants(rows);
        setBetweenCycle(watch);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Could not read the directory.");
        setGrants([]);
      });
    return () => {
      active = false;
    };
  }, [loadFederal]);

  useEffect(() => {
    let active = true;
    setPack(null);
    setPackNote("");
    loadPack({ data: { industry: packIndustry } })
      .then((result) => {
        if (!active) return;
        setPack(result.items);
        setPackNote(result.reason);
      })
      .catch(() => {
        if (!active) return;
        setPack([]);
        setPackNote("The price table is not reachable just now.");
      });
    return () => {
      active = false;
    };
  }, [loadPack, packIndustry]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const stateOptions = useMemo(() => {
    const codes = new Set<string>();
    for (const grant of [...(grants ?? []), ...betweenCycle])
      for (const code of grant.states ?? []) if (code !== "ALL") codes.add(code);
    return [...codes].sort();
  }, [grants, betweenCycle]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    // Between-cycle records join the pool only once the visitor has narrowed it,
    // so open programs are what an untouched directory lists.
    const pool =
      needle || state !== "all"
        ? dedupePreviewRows([...(grants ?? []), ...betweenCycle])
        : (grants ?? []);
    const filtered = pool.filter((grant) => {
      const scope = grant.states ?? [];
      if (microOnly && !isMicrograntAmount(grant.amount_max)) return false;
      if (state === "national" && scope.length > 0) return false;
      if (state !== "all" && state !== "national" && scope.length > 0 && !scope.includes(state))
        return false;
      if (!needle) return true;
      return `${grant.title} ${grant.summary_text ?? ""} ${grant.funder_name ?? ""} ${(
        grant.keywords ?? []
      ).join(" ")}`
        .toLowerCase()
        .includes(needle);
    });
    return sortPreviewRows(filtered, state);
  }, [grants, betweenCycle, query, state, microOnly]);

  const forBusiness = useMemo(
    () => pickGrantsForBusiness(visible, microOnly ? [] : business.words),
    [visible, business.words, microOnly],
  );
  const shown = forBusiness.rows.slice(0, 12);
  const visibleStateCount =
    state === "all" || state === "national"
      ? visible.length
      : visible.filter((grant) => (grant.states ?? []).includes(state)).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Live grant directory preview"
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-4 sm:p-8"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 p-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">Live grant directory</h2>
            <p className="mt-1 text-sm text-slate-600">
              Federal opportunities come live from Grants.gov. The rest are checked by hand, each
              with the funder&apos;s own page, the date it was read, and a plain line about who
              qualifies. A program that is not for your kind of business says so. Pick your
              business type and state to see the programs and real store prices that fit you, with
              no account. An account is asked for only when you want to save, draft or keep the
              work.
            </p>
            <p className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-[11px] font-semibold text-teal-800">
              {PRICING.betaLabel} · {PRICING.betaIsFree ? "Free to use now" : "Paid plan"}
              <a href="/pricing" className="font-semibold text-teal-900 underline">
                See the price
              </a>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:px-6">
          <select
            value={businessKey}
            onChange={(event) => setBusinessKey(event.target.value)}
            aria-label="Business type"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            {TRY_BUSINESSES.map((type) => (
              <option key={type.key} value={type.key}>
                {type.label}
              </option>
            ))}
          </select>
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="bakery, auto repair, daycare…"
              aria-label="Search grants by trade or keyword"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
          </label>
          <select
            value={state}
            onChange={(event) => setState(event.target.value)}
            aria-label="Filter grants by state"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">All states</option>
            <option value="national">National only</option>
            {stateOptions.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={microOnly}
            onClick={() => setMicroOnly((value) => !value)}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold transition ${
              microOnly
                ? "border-teal-600 bg-teal-600 text-white"
                : "border-slate-300 bg-white text-slate-700 hover:border-teal-600"
            }`}
          >
            Microgrants ≤ $25k
          </button>
        </div>

        {forBusiness.narrowed && (
          <p className="border-b border-slate-200 bg-white px-6 py-2 text-xs text-slate-500">
            {`Showing ${forBusiness.rows.length} programs that name ${business.label.toLowerCase()}, plus national programs that fit a small business.`}
          </p>
        )}

        {state === "all" && stateCount > 0 && (
          <p className="border-b border-slate-200 bg-white px-6 py-2 text-xs text-slate-500">
            Nationwide programs plus {stateCount} states: {stateOptions.join(" · ")}
          </p>
        )}

        {load && (
          <p
            role="status"
            className="border-b border-slate-200 bg-white px-6 py-2 text-xs text-slate-500"
          >
            {`${visible.length} programs match this view. Checked ${formatUpdated(load.updatedAt) || load.updatedAt}.`}
            {load.federalFailed && " Grants.gov did not answer just now, so the federal list is missing."}
          </p>
        )}

        {state !== "all" && state !== "national" && visibleStateCount < 3 && (
          <p className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-xs text-amber-900">
            {`Few ${state} programs are open. National prizes and city programs below also apply to you.`}
          </p>
        )}

        <div className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto">
          {grants === null && <p className="p-6 text-sm text-slate-500">Loading open programs…</p>}
          {grants !== null && shown.length === 0 && (
            <p className="p-6 text-sm text-slate-500">
              {error
                ? `The directory could not be read just now (${error}).`
                : query || state !== "all"
                  ? "No program in this preview matches that. Sign in and we will match the whole directory to your business."
                  : "No programs are readable right now. Sign in and we will keep watching."}
            </p>
          )}
          {shown.map((grant) => (
            <article
              key={grant.id}
              className="flex flex-col gap-1 px-6 py-4 sm:flex-row sm:justify-between"
            >
              <div className="min-w-0">
                <h3 className="text-sm font-semibold leading-snug text-slate-900">{grant.title}</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {grant.funder_name || grant.funder || "Funder listed on the record"} ·{" "}
                  {previewScopeLabel(grant.states, grant.scope_stated !== false)}
                  {grant.origin === "curated" ? " · Checked program" : ""}
                  {grant.origin === "federal" ? " · Live from Grants.gov" : ""}
                </p>
                {grant.eligibility_line && (
                  <p className="mt-1 text-xs font-medium text-slate-700">{grant.eligibility_line}</p>
                )}
                {grant.audience_note && (
                  <p className="mt-1 text-xs font-semibold text-amber-800">
                    {grant.audience_note}
                  </p>
                )}
                {isBetweenCyclesProgram(grant) && (
                  <p className="mt-1.5 w-fit rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                    Between rounds · check the next cycle
                  </p>
                )}
              </div>
              <div className="shrink-0 text-left sm:max-w-[19rem] sm:text-right">
                <p className="text-xs font-semibold text-teal-700">
                  {amountLabel(grant.amount_max)}
                </p>
                <p className="text-xs text-slate-500">{closeLabel(grant)}</p>
                {grant.source_url && (
                  <a
                    href={grant.source_url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-[11px] font-medium text-teal-700 underline"
                  >
                    Funder&apos;s page
                  </a>
                )}
                {grant.checked_on && (
                  <p className="text-[11px] text-slate-400">
                    Checked {formatUpdated(grant.checked_on)}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>

        <section aria-label="Real prices for this business type" className="border-t border-slate-200 px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900">
              Real prices: salon starter pack
            </h3>
            <p className="text-[11px] text-slate-500">Read from the store page. Not estimates.</p>
          </div>
          {business.packIndustry === "" && (
            <p className="mt-1 text-xs text-slate-600">
              No price pack for this business type yet. The salon pack is shown as an example of
              what a saved price looks like.
            </p>
          )}
          {pack === null && !packNote && (
            <p className="mt-2 text-sm text-slate-500">Loading saved prices…</p>
          )}
          {packNote && <p className="mt-2 text-sm text-slate-600">{packNote}</p>}
          {pack !== null && pack.length > 0 && (
            <>
              <ul className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
                {pack.map((item) => (
                  <li key={item.label} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        {item.label}
                        {item.quantity > 1 ? ` × ${item.quantity}` : ""}
                      </p>
                      {item.price ? (
                        <>
                          <a
                            href={item.price.productUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="text-xs text-teal-700 underline"
                          >
                            {item.price.productName}
                          </a>
                          <p className="text-[11px] text-slate-500">
                            {item.price.storeName}
                            {item.price.variant ? ` · ${item.price.variant}` : ""} ·{" "}
                            {item.price.old ? "old — confirm" : item.price.readLabel}
                          </p>
                        </>
                      ) : (
                        <p className="text-xs text-slate-500">No price found yet.</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {item.price ? (
                        <>
                          <p className="text-sm font-semibold text-slate-900">
                            {item.price.priceText}
                          </p>
                          {item.quantity > 1 && (
                            <p className="text-[11px] text-slate-500">
                              {item.price.priceText} each
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="text-xs text-slate-500">—</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-slate-700">
                <span className="font-semibold">
                  {`Pack total: ${packTotalText(
                    pack.map((item) => ({
                      quantity: item.quantity,
                      priceCents: item.price?.priceCents ?? null,
                    })),
                  )}`}
                </span>{" "}
                — the sum of these saved prices. Freight and tax are separate.
              </p>
            </>
          )}
          <p className="mt-3 text-xs text-slate-600">
            {priceSummary()}{" "}
            <a href="/pricing" className="font-semibold text-teal-800 underline">
              What AutoGrant costs
            </a>
            . Prices and grants are open to everyone. An account adds saving and drafting.
          </p>
        </section>

        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-600">
            {grants === null
              ? "Preview only."
              : `${visible.length} programs · preview only.`}{" "}
            Matching, saving and proposal drafting need an account.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#062e2f] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-teal-800"
          >
            Save and draft with a free account
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
