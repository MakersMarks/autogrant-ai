import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Printer } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { acknowledgeOwnerAlerts, loadAnalytics } from "@/lib/analytics/analytics.functions";
import type { OwnerAlert, OwnerInbox } from "@/lib/analytics/owner-alert";
import {
  funnelReport,
  grantLeaderboard,
  trafficReport,
  type AnalyticsEvent,
  type AnalyticsRange,
} from "@/lib/analytics/events";
import {
  applicationSummary,
  boardKpis,
  boardTakeaways,
  velocityFunnel,
  type ApplicationSummary,
  type DirectoryFacts,
  type FounderSummary,
} from "@/lib/analytics/board";
import { sectorName } from "@/lib/grants";

type Security = {
  flagged: boolean;
  flaggedEmail: string;
  inboxSaved?: boolean;
  alertSent: boolean;
  alertReason: string;
};

type LoadResult = {
  ok: boolean;
  configured: boolean;
  status?: number;
  reason: string;
  events: AnalyticsEvent[];
  founders?: FounderSummary | null;
  applications?: ApplicationSummary | null;
  directory?: DirectoryFacts | null;
  security?: Security | null;
  inbox?: OwnerInbox | null;
  ownerEmail?: string;
  emailAlerts?: boolean;
};

type Loader = (input: { data: { days: AnalyticsRange } }) => Promise<LoadResult>;
type Acknowledger = (input: { data: Record<string, never> }) => Promise<{ cleared: number }>;

const load: Loader = loadAnalytics as unknown as Loader;
const acknowledge: Acknowledger = acknowledgeOwnerAlerts as unknown as Acknowledger;

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";
const rowLabel = "text-[10px] font-semibold uppercase tracking-[0.14em] text-teal-200/60";
const num = "tabular-nums";

function pctText(value: number | null): string {
  return value === null ? "Not tracked" : `${value}%`;
}

function Kpi({
  label,
  value,
  hint,
  testId,
}: {
  label: string;
  value: string;
  hint: string;
  testId?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <p className={rowLabel}>{label}</p>
      <p className={`mt-1 text-2xl font-bold text-slate-900 ${num}`} data-testid={testId}>
        {value}
      </p>
      <p className="mt-0.5 text-[11px] leading-snug text-teal-200/60">{hint}</p>
    </div>
  );
}

function List({
  title,
  items,
  total,
  unit,
}: {
  title: string;
  items: Array<{ key: string; count: number }>;
  total: number;
  unit: string;
}) {
  return (
    <div className="min-w-0">
      <p className={rowLabel}>{title}</p>
      {items.length ? (
        <ul className="mt-1.5 space-y-1">
          {items.slice(0, 5).map((item) => (
            <li key={item.key} className="flex items-baseline justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-slate-700">{item.key}</span>
              <span className={`shrink-0 text-teal-200/60 ${num}`}>
                {item.count}
                {total > 0 ? ` · ${Math.round((item.count / total) * 100)}%` : ""} {unit}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-teal-200/60">No {unit} recorded yet.</p>
      )}
    </div>
  );
}

/**
 * The owner's private view of the app's own records. Every number is a count of
 * stored rows or a fact from the checked directory; a measure the product does
 * not record says "Not tracked" instead of showing a zero that looks real.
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

  const dismissAlerts = async () => {
    if (!result) return;
    const acknowledged = await acknowledge({ data: {} }).catch(() => ({ cleared: 0 }));
    if (!acknowledged.cleared || !result.inbox) return;
    const now = new Date().toISOString();
    const next: LoadResult = {
      ...result,
      inbox: {
        ...result.inbox,
        alerts: result.inbox.alerts.map((alert: OwnerAlert) =>
          alert.readAt ? alert : { ...alert, readAt: now },
        ),
      },
    };
    setResult(next);
  };

  if (signedOut) {
    return (
      <main className="min-h-screen bg-[#062e2f] p-6 text-white">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-lg font-bold">Owner analytics</h1>
          <p className="mt-2 text-sm text-teal-50/80">
            Sign in on the main app first, then open this page again.
          </p>
          <a href="/" className="mt-4 inline-block text-sm font-semibold text-amber-300 underline">
            Back to workspace
          </a>
        </div>
      </main>
    );
  }

  const traffic = result?.ok ? trafficReport(result.events, days) : null;
  const funnel = result?.ok ? funnelReport(result.events) : null;
  const demand = result?.ok ? grantLeaderboard(result.events) : [];
  const founders = result?.founders ?? null;
  const applications = result?.applications ?? null;
  const applied = applications ?? applicationSummary([]);
  const velocity = result?.ok ? velocityFunnel(result.events) : [];
  const kpis = result?.ok && traffic && founders ? boardKpis(traffic, founders, applied) : null;
  const takeaways = result?.ok && traffic ? boardTakeaways(traffic, velocity, demand) : [];
  const reason = result?.reason ?? failure;
  const needsSetup = !loading && result !== null && !result.ok && result.configured === false;
  const refused = result?.status === 403;
  const unreadAlerts =
    result?.ok && result.inbox?.alerts ? result.inbox.alerts.filter((alert) => !alert.readAt) : [];

  return (
    <main className="operator-workspace min-h-screen bg-[#f5f8f7] pb-12 print:bg-white">
      <header className="bg-[#062e2f] px-4 pb-5 pt-4 text-white sm:px-6 print:bg-white print:text-slate-900">
        <div className="mx-auto max-w-6xl space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <a
                href="/"
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 underline underline-offset-4 print:hidden"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                Back to Workspace
              </a>
              <h1 className="mt-1.5 font-display text-xl font-bold leading-tight sm:text-2xl">
                Executive Board Intelligence
              </h1>
              <p className="mt-1 text-xs text-teal-50/70">
                AutoGrant AI · counts of stored records, last {days} days. Not estimates.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {([7, 30, 90] as const).map((range) => (
                <button
                  key={range}
                  type="button"
                  onClick={() => changeRange(range)}
                  aria-pressed={days === range}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    days === range
                      ? "border-amber-300 bg-amber-300 text-[#062e2f]"
                      : "border-teal-700 bg-teal-900/40 text-teal-50"
                  }`}
                >
                  {range}D
                </button>
              ))}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-[#062e2f]"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden />
                Print / Export PDF
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-4 px-4 pt-4 sm:px-6">
        {!loading && result?.ok ? (
          <section
            aria-label="Owner notifications"
            data-testid="owner-notice"
            className={`${card} space-y-2 border-teal-200/80 bg-teal-50/60`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="text-xs text-slate-700">
                Signed in as{" "}
                <span className="font-semibold text-teal-900" data-testid="owner-email">
                  {result.ownerEmail ?? "the owner account"}
                </span>{" "}
                · this board is private to this account.
              </p>
              <p className="text-[11px] text-teal-200/60">
                {result.emailAlerts
                  ? "Email alerts are on."
                  : "Email alerts are off. Add RESEND_API_KEY when you get it; new alerts show here until then."}
              </p>
            </div>
            {unreadAlerts.length ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-amber-800" data-testid="owner-alert-count">
                  {unreadAlerts.length} blocked access attempt
                  {unreadAlerts.length === 1 ? "" : "s"} since you last checked.
                </p>
                <ul className="space-y-1">
                  {unreadAlerts.slice(0, 3).map((alert) => (
                    <li
                      key={`${alert.at}-${alert.userId}`}
                      className="text-[11px] text-teal-200/60"
                    >
                      {alert.email || "An account"} tried {alert.path} ·{" "}
                      {new Date(alert.at).toLocaleString("en-US")}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => void dismissAlerts()}
                  className="rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-900"
                >
                  Mark as read
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-teal-200/60" data-testid="owner-alert-none">
                {result.inbox?.available === false
                  ? "The alert inbox could not be read just now."
                  : "No blocked access attempts since you last checked."}
              </p>
            )}
          </section>
        ) : null}

        {loading ? <p className="text-sm text-teal-200/60">Loading the owner records…</p> : null}

        {!loading && reason ? (
          <section className={`${card} space-y-2`}>
            <h2 className="text-sm font-bold text-slate-900">
              {refused ? "This dashboard is private" : "Analytics could not load"}
            </h2>
            <p className="text-sm text-slate-700">{reason}</p>
            {refused && result?.security ? (
              <p className="text-xs text-teal-200/60">
                {result.security.flagged
                  ? "The account was flagged."
                  : "The account could not be flagged."}{" "}
                {result.security.alertSent
                  ? "The owner was emailed."
                  : `The owner was not emailed: ${result.security.alertReason}`}{" "}
                {result.security.inboxSaved
                  ? "The owner will see this attempt on the owner analytics tab."
                  : "The owner inbox could not be updated."}
              </p>
            ) : null}
            {needsSetup ? (
              <p className="text-xs text-teal-200/60">
                Run <code className="rounded bg-slate-100 px-1">docs/analytics-schema.sql</code> in
                your Supabase SQL editor, then reload this page.
              </p>
            ) : null}
            <a href="/" className="inline-block text-sm font-semibold text-teal-800 underline">
              Back to workspace
            </a>
          </section>
        ) : null}

        {!loading && result?.ok && traffic ? (
          <>
            {/* Tier 1 — the four numbers a board asks for first. */}
            <section
              aria-label="Board metrics"
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Kpi
                label="Visits"
                value={String(kpis?.visits ?? traffic.visits)}
                hint={`${traffic.pageviews} pageviews · ${traffic.viewsPerVisit.toFixed(2)} per visit`}
                testId="stat-visits"
              />
              <Kpi
                label="Founder accounts"
                value={founders ? String(founders.total) : "Not tracked"}
                hint={
                  founders
                    ? `${kpis?.newFounders ?? 0} new in this window`
                    : "Profiles could not be read"
                }
                testId="stat-founders"
              />
              <Kpi
                label="Draft readiness"
                value={pctText(kpis?.readinessPct ?? null)}
                hint={
                  kpis
                    ? `${kpis.readinessCount} founder${kpis.readinessCount === 1 ? "" : "s"} saved an application draft`
                    : "No founder records"
                }
                testId="stat-ready"
              />
              <Kpi
                label="Equity reach"
                value={pctText(kpis?.equityPct ?? null)}
                hint={
                  kpis
                    ? `${kpis.equityCount} founder${kpis.equityCount === 1 ? "" : "s"} named an owner demographic`
                    : "No founder records"
                }
                testId="stat-equity"
              />
            </section>

            <p className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-teal-200/60">
              <span>
                {result.directory
                  ? `${result.directory.programs} checked programs are open or between cycles.`
                  : "Directory facts are not available."}
              </span>
              <span>
                {result.directory?.largestAward
                  ? `Largest single published award: $${result.directory.largestAward.toLocaleString("en-US")} (never a sum).`
                  : "No program publishes a maximum award."}
              </span>
              <span>Pageviews: {traffic.pageviews}</span>
            </p>

            {/* Tier 2 — where founders drop out. */}
            <section className={card} aria-label="Application velocity funnel">
              <h2 className="text-sm font-bold text-slate-900">Application velocity funnel</h2>
              <p className="mt-0.5 text-[11px] text-teal-200/60">
                Sessions that reached each event at least once in this window.
              </p>
              <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {velocity.map((stage, index) => (
                  <li
                    key={stage.key}
                    data-testid={`velocity-${stage.key}`}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-teal-200/60">
                      Step {index + 1}
                    </p>
                    <p className="mt-1 text-xs font-semibold leading-snug text-slate-800">
                      {stage.label}
                    </p>
                    <p className={`mt-2 text-2xl font-bold text-slate-900 ${num}`}>
                      {stage.sessions}
                    </p>
                    <p className="text-[11px] text-teal-200/60">
                      {index === 0
                        ? "sessions"
                        : `${stage.ofVisitorsPct}% of visitors · ${stage.keptFromPrevious ?? 0}% kept`}
                    </p>
                    {stage.dropped ? (
                      <p className="mt-1 text-[11px] font-semibold text-amber-700">
                        {stage.dropped} stopped before this step
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>

              {funnel ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                    Every recorded step
                  </summary>
                  <ul className="mt-2 space-y-1.5">
                    {funnel.map((step) => (
                      <li
                        key={step.key}
                        data-testid={`funnel-${step.key}`}
                        className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs"
                      >
                        <span className="text-slate-700">{step.label}</span>
                        <span className={`shrink-0 text-teal-200/60 ${num}`}>
                          {step.sessions} sessions
                          {step.keptFromPrevious === null
                            ? ""
                            : ` · ${step.keptFromPrevious}% kept`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>

            {/* Tier 3 — demand and who the founders are. */}
            <div className="grid gap-4 lg:grid-cols-2">
              <section className={card} aria-label="Grant demand leaderboard">
                <h2 className="text-sm font-bold text-slate-900">Top grant demand</h2>
                <p className="mt-0.5 text-[11px] text-teal-200/60">
                  Named grants with a view, save or proposal event. Sorted by all three.
                </p>
                {demand.length ? (
                  <table className="mt-2 w-full text-left text-xs">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-wide text-teal-200/60">
                        <th className="py-1 font-semibold">Program</th>
                        <th className="py-1 text-right font-semibold">Views</th>
                        <th className="py-1 text-right font-semibold">Saves</th>
                        <th className="py-1 text-right font-semibold">Drafts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {demand.slice(0, 5).map((grant) => (
                        <tr key={grant.name}>
                          <td className="max-w-[16rem] truncate py-1.5 pr-2 text-slate-800">
                            {grant.name}
                          </td>
                          <td className={`py-1.5 text-right text-teal-200/60 ${num}`}>
                            {grant.views}
                          </td>
                          <td className={`py-1.5 text-right text-teal-200/60 ${num}`}>
                            {grant.saves}
                          </td>
                          <td className={`py-1.5 text-right text-teal-200/60 ${num}`}>
                            {grant.drafts}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="mt-2 text-xs text-teal-200/60">No named grant events yet.</p>
                )}
              </section>

              <section className={card} aria-label="Founder profile">
                <h2 className="text-sm font-bold text-slate-900">Founder profile</h2>
                {founders ? (
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    <List
                      title="Structure"
                      items={founders.entityTypes}
                      total={founders.total}
                      unit="founders"
                    />
                    <List
                      title="Industry"
                      items={founders.sectors.map((item) => ({
                        key: sectorName(item.key),
                        count: item.count,
                      }))}
                      total={founders.total}
                      unit="founders"
                    />
                    <List
                      title="Funding goal"
                      items={founders.goals}
                      total={founders.total}
                      unit="founders"
                    />
                    <List
                      title="Applications"
                      items={applied.byStatus}
                      total={applied.started}
                      unit="applications"
                    />
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-teal-200/60">
                    Founder profiles could not be read, so no archetype is shown.
                  </p>
                )}
                <p className="mt-3 text-[11px] text-teal-200/60">
                  {founders
                    ? `${founders.onboarded} of ${founders.total} founders finished onboarding · ${applied.started} applications started · ${applied.withNarrative} with saved narrative.`
                    : "Onboarding and application counts are not available."}
                </p>
              </section>
            </div>

            {/* Tier 4 — the three sentences for the meeting. */}
            <section
              className="rounded-2xl border border-[#062e2f]/20 bg-[#062e2f] p-4 text-white sm:p-5"
              aria-label="Board takeaways"
            >
              <h2 className="text-sm font-bold">Board takeaways</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {takeaways.map((item, index) => (
                  <li key={index} className="flex gap-2">
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        item.tone === "strength"
                          ? "bg-teal-300"
                          : item.tone === "bottleneck"
                            ? "bg-amber-300"
                            : "bg-sky-300"
                      }`}
                      aria-hidden
                    />
                    <span className="text-teal-50/90">{item.text}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[10px] uppercase tracking-[0.14em] text-teal-200/60">
                Each line is tied to a counted fact in this window.
              </p>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
