import { useCallback, useEffect, useState } from "react";

import { loadWeeklyBrief } from "@/lib/research/weekly-brief.functions";
import {
  briefWindow,
  type BriefItem,
  type BriefTheme,
  type SiteVerdict,
  type WeeklyBrief,
} from "@/lib/research/weekly-brief";

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";

type Result = {
  ok: boolean;
  configured: boolean;
  reason: string;
  brief: WeeklyBrief | null;
  attemptedAt: string | null;
  themes: BriefTheme[];
  ran: boolean;
};

type Loader = (input: { data: { force?: boolean } }) => Promise<Result>;

const load: Loader = loadWeeklyBrief as unknown as Loader;

const KIND_LABEL: Record<BriefItem["kind"], string> = {
  user_voice: "Founder voice",
  market: "Market",
  competitor: "Competitor",
};

const VERDICT: Record<SiteVerdict, { label: string; tone: string }> = {
  solved: { label: "We solve this", tone: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  partial: { label: "Partly covered", tone: "border-amber-300 bg-amber-50 text-amber-800" },
  missing: { label: "Not yet", tone: "border-rose-300 bg-rose-50 text-rose-800" },
};

/**
 * What the market said this week, checked against this site.
 *
 * The run happens at most once a week when the owner opens the page. Nothing in
 * this panel changes the product. A finding is a short quote and a link, never a
 * copied page, and the source is always one click away.
 */
export function WeeklyBriefPanel() {
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState("");

  const read = useCallback(async (force: boolean) => {
    if (force) setRunning(true);
    else setLoading(true);
    setFailure("");
    try {
      const next = await load({ data: force ? { force: true } : {} });
      setResult(next);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The weekly brief could not be read.");
    } finally {
      setLoading(false);
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    void read(false);
  }, [read]);

  const brief = result?.brief ?? null;
  const window = brief ? briefWindow(brief) : null;
  const weeksByTheme = new Map((result?.themes ?? []).map((theme) => [theme.id, theme.weeks]));
  const unsolved = brief ? brief.items.filter((item) => item.verdict !== "solved").length : 0;

  return (
    <section className={card} aria-label="What the market is saying">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900">What the market is saying</h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            A weekly search of founder forums, grant reviews and competitor news, checked against
            this site. One short quote and a link per finding. Nothing changes without you.
          </p>
        </div>
        <button
          type="button"
          disabled={running || loading}
          onClick={() => void read(true)}
          className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 disabled:opacity-50"
        >
          {running ? "Searching…" : "Run research now"}
        </button>
      </div>

      {failure ? (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {failure}
        </p>
      ) : null}
      {result?.reason ? <p className="mt-2 text-xs text-amber-800">{result.reason}</p> : null}

      {loading && !brief ? (
        <p className="mt-3 text-xs text-slate-500">Opening the latest brief…</p>
      ) : null}

      {brief && window ? (
        <>
          <p className="mt-2 text-[11px] text-slate-500">
            Week of {window.from} to {window.to} · {brief.items.length} finding
            {brief.items.length === 1 ? "" : "s"} · {unsolved} not fully covered
          </p>
          <p className="mt-2 text-sm text-slate-800">{brief.summary}</p>
          <ul className="mt-3 space-y-3">
            {brief.items.map((item) => {
              const verdict = VERDICT[item.verdict];
              return (
                <li key={item.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-slate-300 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                      {KIND_LABEL[item.kind]}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${verdict.tone}`}
                    >
                      {verdict.label}
                    </span>
                    <span className="text-[10px] uppercase tracking-wide text-slate-400">
                      {item.effort} change
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-slate-900">
                    {item.theme}
                    {(weeksByTheme.get(item.id) ?? 1) > 1 ? (
                      <span className="ml-1.5 font-normal text-amber-700">
                        seen {weeksByTheme.get(item.id)} weeks
                      </span>
                    ) : null}
                  </p>
                  <blockquote className="mt-1 border-l-2 border-slate-200 pl-2 text-xs italic text-slate-700">
                    “{item.quote}”
                    <span className="not-italic text-slate-500">
                      {" "}
                      —{" "}
                      {item.sources.map((source, index) => (
                        <span key={source.url}>
                          {index > 0 ? ", " : ""}
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="font-semibold text-teal-800 underline"
                          >
                            {source.title}
                          </a>
                        </span>
                      ))}
                    </span>
                  </blockquote>
                  <p className="mt-1.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">On this site:</span>{" "}
                    {item.evidence}
                  </p>
                  <p className="mt-1 text-xs text-slate-700">
                    <span className="font-semibold">Recommended:</span> {item.proposal}
                  </p>
                </li>
              );
            })}
          </ul>
          <details className="mt-2">
            <summary className="cursor-pointer text-[11px] font-semibold text-slate-600">
              Searches behind this brief
            </summary>
            <ul className="mt-1 list-disc pl-5 text-[11px] text-slate-500">
              {brief.queries.map((query) => (
                <li key={query}>{query}</li>
              ))}
            </ul>
          </details>
        </>
      ) : null}

      {!loading && !brief && !result?.reason ? (
        <p className="mt-2 text-xs text-slate-500">
          No brief yet. The first run happens when the owner page opens.
        </p>
      ) : null}
    </section>
  );
}
