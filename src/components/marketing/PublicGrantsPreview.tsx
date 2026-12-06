import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { supabase } from "../../integrations/supabase/client";
import {
  curatedPreviewRows,
  decodePreviewText,
  dedupePreviewRows,
  isMicrograntAmount,
  previewScopeLabel,
  sortPreviewRows,
  type PreviewProgram,
} from "../../lib/grants/preview-ranking";

/**
 * A visitor who will never make an account still needs to see that the
 * directory is real. This panel reads the same public `site_grants` table the
 * signed-in feed reads, adds the curated national and state programs, and
 * filters by trade, state and the small-grant tier, so an Iowa baker or a Texas
 * mechanic can find their own money. A between-cycle state program is shown
 * with its funder's own wording, never an invented deadline. It carries no matching, saving or drafting: those need a profile
 * and an account, which is the whole point of the sign-in button at the bottom.
 */
type PreviewGrant = PreviewProgram;

const PREVIEW_COLUMNS =
  "id,title,funder_name,funder,amount_max,close_date,is_rolling,states,summary_text";
/** Enough rows to filter in the browser without a slow scan of the table. */
const POOL_ROWS = 80;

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
 * Curated programs, loaded as their own chunk only when the preview opens.
 * The nightly crawlers cover Iowa, Tennessee, Minnesota and South Carolina;
 * the curated state registry adds the states whose programs are checked by
 * hand, so the directory is not four states wide for a visitor elsewhere.
 */
async function readCurated(): Promise<PreviewGrant[]> {
  const [{ corporateRegistry }, { stateRegistry }] = await Promise.all([
    import("../../lib/grants/sources/corporate-registry"),
    import("../../lib/grants/sources/state-registry"),
  ]);
  return curatedPreviewRows([...corporateRegistry, ...stateRegistry], undefined, {
    includeStateDirectories: true,
  });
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
    scope_stated: (row.states ?? []).some((code) => code !== "ALL") || !CITY_OR_STATE_HINT.test(text),
  };
}

/** Rows that state money and a date first; then rolling programs with money. */
async function readPool(): Promise<PreviewGrant[]> {
  const today = new Date().toISOString().slice(0, 10);
  // Coming deadlines first, then rolling programs that state an amount. Both
  // stay on an indexed column: a scan ordered by "is rolling" times out on this
  // table, and only a few dozen rows in the whole directory carry a stated
  // amount, so the dated page cannot also require one.
  const dated = supabase
    .from("site_grants")
    .select(PREVIEW_COLUMNS)
    .gte("close_date", today)
    .order("close_date", { ascending: true })
    .limit(POOL_ROWS);
  const rolling = supabase
    .from("site_grants")
    .select(PREVIEW_COLUMNS)
    .gt("amount_max", 0)
    .is("close_date", null)
    .order("close_date", { ascending: true })
    .limit(30);
  const [first, second, curated] = await Promise.all([
    dated,
    rolling,
    readCurated().catch(() => [] as PreviewGrant[]),
  ]);
  // A page that fails costs those programs, not the preview: one slow directory
  // query must not hide the national programs that do not depend on it.
  const live: PreviewGrant[] = [
    ...((first.data ?? []) as PreviewGrant[]),
    ...((second.data ?? []) as PreviewGrant[]),
  ].map((row) => ({ ...row, origin: "live" as const, ...liveScope(row) }));
  const rows: PreviewGrant[] = [...live, ...curated];
  if (rows.length === 0 && first.error) throw new Error(first.error.message);
  return dedupePreviewRows(rows);
}

export function PublicGrantsPreview({
  onClose,
  onSignIn,
}: {
  onClose: () => void;
  onSignIn: () => void;
}) {
  const [grants, setGrants] = useState<PreviewGrant[] | null>(null);
  const [stateCount, setStateCount] = useState(0);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [microOnly, setMicroOnly] = useState(false);

  useEffect(() => {
    let active = true;
    readPool()
      .then((rows) => {
        if (!active) return;
        const codes = new Set<string>();
        for (const row of rows) {
          for (const code of row.states ?? []) if (code !== "ALL") codes.add(code);
        }
        setStateCount(codes.size);
        setGrants(rows);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Could not read the directory.");
        setGrants([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const stateOptions = useMemo(() => {
    const codes = new Set<string>();
    for (const grant of grants ?? [])
      for (const code of grant.states ?? []) if (code !== "ALL") codes.add(code);
    return [...codes].sort();
  }, [grants]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = (grants ?? []).filter((grant) => {
      const scope = grant.states ?? [];
      if (microOnly && !isMicrograntAmount(grant.amount_max)) return false;
      if (state === "national" && scope.length > 0) return false;
      if (state !== "all" && state !== "national" && scope.length > 0 && !scope.includes(state))
        return false;
      if (!needle) return true;
      return `${grant.title} ${grant.summary_text ?? ""} ${grant.funder_name ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
    return sortPreviewRows(filtered, state);
  }, [grants, query, state, microOnly]);

  const shown = visible.slice(0, 9);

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
              Nationwide programs are listed first; pick your state to put your own programs first.
              Amounts and deadlines are the funder&apos;s own, and a program between cycles says so.
              Browsing is free — an account matches them to your business, saves them and drafts the
              application.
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

        <div className="flex flex-col gap-2 border-b border-slate-200 bg-slate-50 px-6 py-3 sm:flex-row">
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

        {state === "all" && stateCount > 0 && (
          <p className="border-b border-slate-200 bg-white px-6 py-2 text-xs text-slate-500">
            Nationwide programs plus {stateCount} states: {stateOptions.join(" · ")}
          </p>
        )}

        <div className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto">
          {grants === null && (
            <p className="p-6 text-sm text-slate-500">Loading live opportunities…</p>
          )}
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
            <article key={grant.id} className="flex flex-col gap-1 px-6 py-4 sm:flex-row sm:justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold leading-snug text-slate-900">{grant.title}</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {grant.funder_name || grant.funder || "Funder listed on the record"} ·{" "}
                  {previewScopeLabel(grant.states, grant.scope_stated !== false)}
                  {grant.origin === "curated" ? " · Curated program" : ""}
                </p>
              </div>
              <div className="shrink-0 text-left sm:text-right">
                <p className="text-xs font-semibold text-teal-700">{amountLabel(grant.amount_max)}</p>
                <p className="text-xs text-slate-500">{closeLabel(grant)}</p>
              </div>
            </article>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-600">
            {grants === null
              ? "Preview only."
              : `${shown.length} of ${visible.length} programs shown · preview only.`}{" "}
            Matching, saving and proposal drafting need an account.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#062e2f] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-teal-800"
          >
            Sign in to match and draft
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
