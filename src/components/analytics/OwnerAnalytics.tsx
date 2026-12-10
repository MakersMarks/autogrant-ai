import { useCallback, useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { loadAnalytics } from "@/lib/analytics/analytics.functions";
import {
  funnelReport,
  grantLeaderboard,
  growthSuggestions,
  trafficReport,
  type AnalyticsEvent,
  type AnalyticsRange,
} from "@/lib/analytics/events";

type LoadResult = {
  ok: boolean;
  configured: boolean;
  reason: string;
  events: AnalyticsEvent[];
};

type Loader = (input: { data: { days: AnalyticsRange } }) => Promise<LoadResult>;

const load: Loader = loadAnalytics as unknown as Loader;

const card = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const heading = "text-sm font-bold text-slate-900";

function Stat({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3" data-testid={testId}>
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">{value}</div>
      {hint ? <div className="mt-0.5 text-[11px] text-slate-500">{hint}</div> : null}
    </div>
  );
}

function SplitList({ items, unitLabel }: { items: Array<{ key: string; count: number }>; unitLabel: string }) {
  if (!items.length) return <p className="text-xs text-slate-500">Nothing recorded yet.</p>;
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={item.key} className="flex items-center justify-between gap-3 text-xs">
          <span className="truncate text-slate-700">{item.key}</span>
          <span className="shrink-0 tabular-nums text-slate-500">
            {item.count} {unitLabel}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The owner's private view of the app's own event table. Every number here is
 * a count of stored rows; a window with too little data says so.
 */
export function OwnerAnalytics() {
  const [signedOut, setSignedOut] = useState(false);
  const [days, setDays] = useState<AnalyticsRange>(30);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");

  const read = useCallback(async (range: AnalyticsRange) => {
    setLoading(true);
    setFailure("");
    try {
      const next = await load({ data: { days: range } });
      setResult(next);
    } catch (cause) {
      setResult(null);
      setFailure(cause instanceof Error ? cause.message : "Analytics could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const session = await supabase.auth.getSession();
        if (!active) return;
        if (!session.data.session) {
          setSignedOut(true);
          setLoading(false);
          return;
        }
        await read(30);
      } catch {
        if (!active) return;
        setFailure("The sign-in check could not run. Refresh the page and try again.");
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [read]);

  const changeRange = (next: AnalyticsRange) => {
    setDays(next);
    if (!signedOut) void read(next);
  };

  if (signedOut) {
    return (
      <main className="min-h-screen bg-[#f5f8f7] p-4 sm:p-6">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-lg font-bold text-slate-900">Owner analytics</h1>
          <p className="mt-2 text-sm text-slate-600">
            Sign in on the main app first, then open this page again.
          </p>
          <a href="/" className="mt-3 inline-block text-sm font-semibold text-emerald-700 underline">
            Open AutoGrant
          </a>
        </div>
      </main>
    );
  }

  const traffic = result?.ok ? trafficReport(result.events, days) : null;
  const funnel = result?.ok ? funnelReport(result.events) : null;
  const demand = result?.ok ? grantLeaderboard(result.events) : null;
  const suggestions =
    result?.ok && traffic && funnel && demand ? growthSuggestions(traffic, funnel, demand) : [];
  const reason = result?.reason ?? failure;
  const needsSetup = !loading && result !== null && !result.ok && result.configured === false;
  const peak = Math.max(1, ...(traffic?.byDay.map((day) => day.visits) ?? [0]));

  return (
    <main className="min-h-screen bg-[#f5f8f7] p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900">Owner analytics</h1>
          <p className="text-xs text-slate-500">
            Counts come from the app's own event table, not estimates. Last {days} days.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {([7, 30, 90] as const).map((range) => (
              <button
                key={range}
                type="button"
                onClick={() => changeRange(range)}
                aria-pressed={days === range}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  days === range
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-slate-300 bg-white text-slate-700"
                }`}
              >
                {range} days
              </button>
            ))}
          </div>
        </header>

        {loading ? <p className="text-sm text-slate-500">Loading the event table…</p> : null}

        {!loading && reason ? (
          <section className={`${card} space-y-2`}>
            <h2 className={heading}>Analytics could not load</h2>
            <p className="text-sm text-slate-700">{reason}</p>
            {needsSetup ? (
              <p className="text-xs text-slate-500">
                Run <code className="rounded bg-slate-100 px-1">docs/analytics-schema.sql</code> in
                Lovable first, then reload this page.
              </p>
            ) : null}
          </section>
        ) : null}

        {!loading && result?.ok && traffic && funnel && demand ? (
          <>
            <section className={`${card} space-y-3`}>
              <h2 className={heading}>Traffic</h2>
              <div className="grid gap-2 sm:grid-cols-4">
                <Stat label="Visits" value={String(traffic.visits)} testId="stat-visits" />
                <Stat label="Pageviews" value={String(traffic.pageviews)} testId="stat-pageviews" />
                <Stat label="Views per visit" value={traffic.viewsPerVisit.toFixed(2)} />
                <Stat
                  label="Bounce rate"
                  value={traffic.bounceRate === null ? "Not recorded" : `${traffic.bounceRate}%`}
                />
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-700">Visits by day</h3>
                <ul className="mt-2 space-y-1">
                  {traffic.byDay.slice(-14).map((day) => (
                    <li key={day.date} className="flex items-center gap-2 text-[11px]">
                      <span className="w-16 shrink-0 tabular-nums text-slate-500">
                        {day.date.slice(5)}
                      </span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <span
                          className="block h-full rounded-full bg-emerald-500"
                          style={{ width: `${Math.round((day.visits / peak) * 100)}%` }}
                        />
                      </span>
                      <span className="w-6 text-right tabular-nums text-slate-600">{day.visits}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-700">Device</h3>
                  <SplitList items={traffic.devices} unitLabel="visits" />
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-700">Channel</h3>
                  <SplitList items={traffic.channels} unitLabel="visits" />
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-700">Country</h3>
                  <SplitList items={traffic.countries} unitLabel="visits" />
                </div>
              </div>
            </section>

            <section className={`${card} space-y-2`}>
              <h2 className={heading}>Conversion funnel</h2>
              <ul className="space-y-2">
                {funnel.map((step) => (
                  <li
                    key={step.key}
                    data-testid={`funnel-${step.key}`}
                    className="space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-700">{step.label}</span>
                      <span className="shrink-0 tabular-nums text-slate-600">
                        {step.sessions} sessions
                        {step.keptFromPrevious === null ? "" : ` · ${step.keptFromPrevious}% kept`}
                      </span>
                    </div>
                    <span className="block h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <span
                        className="block h-full rounded-full bg-sky-500"
                        style={{
                          width: `${funnel[0]?.sessions ? Math.round((step.sessions / funnel[0].sessions) * 100) : 0}%`,
                        }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className={`${card} space-y-2`}>
              <h2 className={heading}>Grant demand</h2>
              {demand.length ? (
                <ul className="space-y-1.5">
                  {demand.map((grant) => (
                    <li key={grant.name} className="flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0 truncate text-slate-700">{grant.name}</span>
                      <span className="shrink-0 tabular-nums text-slate-500">
                        {grant.views} views · {grant.saves} saves · {grant.drafts} drafts
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">No named grant events yet.</p>
              )}
            </section>

            <section className={`${card} space-y-2`}>
              <h2 className={heading}>What to fix next</h2>
              <p className="text-[11px] text-slate-500">
                Based on {traffic.visits} visit{traffic.visits === 1 ? "" : "s"} in the last {days}{" "}
                days.
              </p>
              <ul className="list-disc space-y-1 pl-4 text-xs text-slate-700">
                {suggestions.map((suggestion) => (
                  <li key={suggestion}>{suggestion}</li>
                ))}
              </ul>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
