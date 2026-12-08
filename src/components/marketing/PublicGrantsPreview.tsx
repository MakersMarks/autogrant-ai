import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import {
  curatedPreviewRows,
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
import {
  PREVIEW_SNAPSHOT_TIMEOUT_MS,
  PREVIEW_SNAPSHOT_URL,
  parsePreviewSnapshot,
  readCachedPreviewSnapshot,
  writeCachedPreviewSnapshot,
  type PreviewSnapshot,
} from "../../lib/grants/preview-snapshot";
import { withTimeout } from "../../lib/async-timeout";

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
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

type PreviewLoad = {
  rows: PreviewGrant[];
  updatedAt: string | null;
  /** Served from this browser's last good copy. */
  stale: boolean;
  /** The snapshot itself could not be read. */
  liveFailed: boolean;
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
    scope_stated:
      (row.states ?? []).some((code) => code !== "ALL") || !CITY_OR_STATE_HINT.test(text),
  };
}

/**
 * The small snapshot first; this browser's last good copy if that file is slow
 * or missing. Only when both fail does the hand-checked registry stand alone,
 * so a visitor never waits on the whole database or sees an empty panel.
 */
async function readSnapshot(): Promise<{ snapshot: PreviewSnapshot; stale: boolean }> {
  try {
    const response = await withTimeout(
      fetch(PREVIEW_SNAPSHOT_URL, { headers: { accept: "application/json" } }),
      PREVIEW_SNAPSHOT_TIMEOUT_MS,
      "The directory took too long to load.",
    );
    if (!response.ok) throw new Error(`The directory answered ${response.status}.`);
    const snapshot = parsePreviewSnapshot(await response.json());
    if (!snapshot) throw new Error("The directory file could not be read.");
    writeCachedPreviewSnapshot(snapshot);
    return { snapshot, stale: false };
  } catch (error) {
    const cached = readCachedPreviewSnapshot();
    if (cached) return { snapshot: cached, stale: true };
    throw error;
  }
}

async function readPool(): Promise<PreviewLoad> {
  const [liveResult, curatedResult] = await Promise.allSettled([readSnapshot(), readCurated()]);
  const curated = curatedResult.status === "fulfilled" ? curatedResult.value : [];
  if (liveResult.status !== "fulfilled") {
    return { rows: dedupePreviewRows(curated), updatedAt: null, stale: false, liveFailed: true };
  }
  const { snapshot, stale } = liveResult.value;
  const live: PreviewGrant[] = snapshot.programs.map((row) => ({
    ...row,
    origin: "live" as const,
    ...liveScope(row),
  }));
  return {
    rows: dedupePreviewRows([...live, ...curated]),
    updatedAt: snapshot.updatedAt,
    stale,
    liveFailed: false,
  };
}

/** Business programs with an amount and a real window first; amount-only rows fill a short list. */
function usablePreviewRows(rows: readonly PreviewGrant[]): PreviewGrant[] {
  const relevant = rows.filter((row) => isBusinessPreviewProgram(row));
  const complete = relevant.filter((row) => hasPreviewFacts(row));
  if (complete.length >= 9) return complete;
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

  useEffect(() => {
    let active = true;
    readPool()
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

  const shown = visible.slice(0, 12);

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

        {load && (
          <p
            role="status"
            className="border-b border-slate-200 bg-white px-6 py-2 text-xs text-slate-500"
          >
            {load.stale
              ? `Showing the last directory we saved${formatUpdated(load.updatedAt) ? ` (${formatUpdated(load.updatedAt)})` : ""}; the live refresh was unavailable.`
              : load.liveFailed
                ? "The live directory could not be reached, so these are curated programs."
                : load.updatedAt
                  ? `Directory updated ${formatUpdated(load.updatedAt)}.`
                  : "Curated programs."}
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
                  {grant.origin === "curated" ? " · Curated program" : ""}
                </p>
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
