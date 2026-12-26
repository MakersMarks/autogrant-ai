import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Printer } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

import { supabase } from "@/integrations/supabase/client";
import { acknowledgeOwnerAlerts, loadAnalytics } from "@/lib/analytics/analytics.functions";
import type { OwnerAlert, OwnerInbox } from "@/lib/analytics/owner-alert";
import {
  changeImpactReport,
  channelConversion,
  clickUsageReport,
  funnelReport,
  grantLeaderboard,
  journeyReport,
  ourSiteHosts,
  timeOnPageReport,
  trafficReport,
  type AnalyticsEvent,
  type AnalyticsRange,
  type ChangeImpact,
  type SiteVisitSummary,
  type VisitorReport,
} from "@/lib/analytics/events";
import { ANALYTICS_CHANGES } from "@/lib/analytics/change-log";
import { draftQualityReport } from "@/lib/analytics/draft-quality";
import { stallReport } from "@/lib/analytics/stall-report";
import { DraftQualityPanel } from "./DraftQualityPanel";
import { LearningPanel } from "./LearningPanel";
import { StallPanel } from "./StallPanel";
import { FitFeedbackPanel } from "./FitFeedbackPanel";
import { fitFeedbackReport } from "@/lib/grants/fit-feedback";
import { WeeklyBriefPanel } from "./WeeklyBriefPanel";
import { SiteAuditPanel } from "./SiteAuditPanel";
import { FoundationReviewPanel } from "./FoundationReviewPanel";
import { PortalSiteScanPanel } from "./PortalSiteScanPanel";
import { ruleProposals } from "@/lib/analytics/rule-proposals";
import {
  applicationSummary,
  boardKpis,
  executiveBriefing,
  quizCompletion,
  quizMicroFunnel,
  quizQuestionCounts,
  quizSetupMix,
  velocityFunnel,
  type ApplicationSummary,
  type DirectoryFacts,
  type FounderSummary,
  type SignupRow,
} from "@/lib/analytics/board";
import { sectorName } from "@/lib/grants";
import { US_STATE_OPTIONS } from "@/lib/intake-choices";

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
  siteVisits?: SiteVisitSummary[];
  siteHosts?: string[];
  visitors?: VisitorReport | null;
  founders?: FounderSummary | null;
  applications?: ApplicationSummary | null;
  signups?: SignupRow[] | null;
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
const rowLabel = "text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500";
const num = "tabular-nums";

function pctText(value: number | null): string {
  return value === null ? "Not tracked" : `${value}%`;
}

function durationText(seconds: number | null): string {
  if (seconds === null) return "Not tracked";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}m ${String(rest).padStart(2, "0")}s`;
}

function changeValue(value: number | null, unit: ChangeImpact["metrics"][number]["unit"]): string {
  if (value === null) return "—";
  if (unit === "percent") return `${value}%`;
  if (unit === "seconds") return durationText(value);
  return String(value);
}

function changeMoment(iso: string): string {
  const day = new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${day} UTC`;
}

function Kpi({
  label,
  value,
  hint,
  testId,
  alert = false,
}: {
  label: string;
  value: string;
  hint: string;
  testId?: string;
  alert?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <p className={rowLabel}>{label}</p>
      <p
        className={`mt-1 text-2xl font-bold ${alert ? "text-amber-700" : "text-slate-900"} ${num}`}
        data-testid={testId}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{hint}</p>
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
              <span className="min-w-0 truncate text-slate-700" title={item.key}>
                {item.key}
              </span>
              <span className={`shrink-0 text-slate-500 ${num}`}>
                {item.count}
                {total > 0 ? ` · ${Math.round((item.count / total) * 100)}%` : ""} {unit}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-slate-500">No {unit} recorded yet.</p>
      )}
    </div>
  );
}

function QuestionBars({
  rows,
}: {
  rows: Array<{ id: string; label: string; sessions: number; lost: number | null }>;
}) {
  if (!rows.length) {
    return <p className="text-[11px] text-slate-500">No question events in this stage yet.</p>;
  }
  const max = Math.max(1, ...rows.map((row) => row.sessions));
  return (
    <ul className="space-y-1.5">
      {rows.map((row) => (
        <li key={row.id} className="min-w-0">
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="min-w-0 truncate text-slate-700">{row.label}</span>
            <span className={`shrink-0 text-slate-500 ${num}`}>{row.sessions}</span>
          </div>
          <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-teal-600"
              style={{ width: `${Math.max(2, Math.round((row.sessions / max) * 100))}%` }}
            />
          </div>
          {row.lost ? (
            <p className="mt-0.5 text-[10px] text-amber-700">
              {row.lost} lost from the question before
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function MixList({
  title,
  items,
  total,
}: {
  title: string;
  items: Array<{ key: string; count: number }>;
  total: number;
}) {
  return (
    <div className="min-w-0">
      <p className={rowLabel}>{title}</p>
      <ul className="mt-1.5 space-y-2">
        {items.slice(0, 6).map((item) => {
          const share = total > 0 ? Math.round((item.count / total) * 100) : 0;
          return (
            <li key={item.key || "not-stated"}>
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="min-w-0 truncate text-slate-700">{item.key || "Not stated"}</span>
                <span className={`shrink-0 text-slate-500 ${num}`}>
                  {item.count} · {share}%
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-teal-600"
                  style={{ width: `${Math.max(3, share)}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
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
  const [openStage, setOpenStage] = useState<string | null>(null);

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
  const siteVisits = result?.siteVisits ?? [];
  const visitors = result?.visitors ?? null;
  const funnel = result?.ok ? funnelReport(result.events) : null;
  const demand = result?.ok ? grantLeaderboard(result.events) : [];
  const quality = result?.ok ? draftQualityReport(result.events) : null;
  const stalls = result?.ok ? stallReport(result.events) : null;
  const fitFeedback = result?.ok ? fitFeedbackReport(result.events) : null;
  const proposals = result?.ok ? ruleProposals(result.events) : [];
  const founders = result?.founders ?? null;
  const applications = result?.applications ?? null;
  const applied = applications ?? applicationSummary([]);
  const velocity = result?.ok ? velocityFunnel(result.events) : [];
  const setupMix = result?.ok ? quizSetupMix(result.events) : null;
  const quiz = result?.ok ? quizMicroFunnel(result.events) : [];
  const questions = result?.ok ? quizQuestionCounts(result.events) : [];
  const completion = result?.ok && traffic ? quizCompletion(result.events, traffic.visits) : null;
  const channels = result?.ok ? channelConversion(result.events) : [];
  const clickUsage = result?.ok ? clickUsageReport(result.events) : [];
  const pageTime = result?.ok ? timeOnPageReport(result.events) : null;
  const journey = result?.ok ? journeyReport(result.events) : [];
  const changeImpacts = result?.ok ? changeImpactReport(result.events, ANALYTICS_CHANGES) : [];
  const kpis = result?.ok && traffic && founders ? boardKpis(traffic, founders, applied) : null;
  const briefing =
    result?.ok && traffic
      ? executiveBriefing({ visits: traffic.visits, quiz, demand, founders })
      : [];
  const exported = velocity.find((stage) => stage.key === "ready")?.sessions ?? 0;
  const quizPct = completion?.pct ?? null;
  const maxDemand = demand.reduce(
    (max, grant) => Math.max(max, grant.views + grant.saves + grant.drafts),
    0,
  );
  const starterQuestions = questions.filter((question) => question.id.startsWith("starter-"));
  const extraQuestions = questions.filter((question) => question.id.includes("-followup-"));
  const readiness = founders
    ? [
        { key: "EIN", count: founders.readiness.withEin },
        { key: "Formation date", count: founders.readiness.withFormationDate },
        { key: "Business address", count: founders.readiness.withAddress },
        { key: "NAICS code", count: founders.readiness.withNaics },
        { key: "UEI", count: founders.readiness.withUei },
      ]
    : [];
  const reason = result?.reason ?? failure;
  const needsSetup = !loading && result !== null && !result.ok && result.configured === false;
  const refused = result?.status === 403;
  const unreadAlerts =
    result?.ok && result.inbox?.alerts ? result.inbox.alerts.filter((alert) => !alert.readAt) : [];

  return (
    <main className="min-h-screen bg-[#f5f8f7] pb-12 print:bg-white">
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
                AutoGrant AI · <span data-testid="board-site">{ourSiteHosts().join(" + ")}</span> ·
                counts of visits to our live sites and records stored by them, last {days} days. Not
                estimates.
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
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-teal-800/60 pt-2 text-[11px] text-teal-50/70 print:text-slate-600">
            <span data-testid="health-database">
              {result?.ok ? "Database: OK" : "Database: Not available"}
            </span>
            <span data-testid="health-directory">
              {result?.directory
                ? `Directory: ${result.directory.programs} checked programs`
                : "Directory: Not available"}
            </span>
            <span data-testid="health-email">
              {result?.emailAlerts ? "Email alerts: On" : "Email alerts: Off"}
            </span>
            <span data-testid="health-test-accounts">Test accounts: left out of every number</span>
            <span data-testid="health-site">Traffic: live sites only · previews not counted</span>
            <span>AI usage: Not tracked</span>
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
              <p className="text-[11px] text-slate-500">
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
                    <li key={`${alert.at}-${alert.userId}`} className="text-[11px] text-slate-500">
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
              <p className="text-[11px] text-slate-500" data-testid="owner-alert-none">
                {result.inbox?.available === false
                  ? "The alert inbox could not be read just now."
                  : "No blocked access attempts since you last checked."}
              </p>
            )}
          </section>
        ) : null}

        {!loading && result?.ok && traffic ? (
          <section
            aria-label="Executive briefing"
            className="rounded-2xl border border-[#062e2f]/20 bg-[#062e2f] p-4 text-white sm:p-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2 className="text-sm font-bold">Executive briefing</h2>
              <p className="text-[10px] uppercase tracking-[0.14em] text-teal-100/60">
                Each line is a count of stored records.
              </p>
            </div>
            <ul className="mt-2 space-y-2 text-sm">
              {briefing.map((item, index) => (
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
          </section>
        ) : null}

        {loading ? (
          <div aria-busy="true" className="space-y-3">
            <p role="status" className="sr-only">
              Loading the owner records…
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((cardIndex) => (
                <div key={cardIndex} className={card}>
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="mt-3 h-8 w-20" />
                  <Skeleton className="mt-3 h-3 w-full" />
                </div>
              ))}
            </div>
            <div className={card}>
              <Skeleton className="h-4 w-40" />
              <Skeleton className="mt-3 h-3 w-full" />
              <Skeleton className="mt-2 h-3 w-5/6" />
              <Skeleton className="mt-2 h-3 w-2/3" />
            </div>
          </div>
        ) : null}

        {!loading && reason ? (
          <section className={`${card} space-y-2`}>
            <h2 className="text-sm font-bold text-slate-900">
              {refused ? "This dashboard is private" : "Analytics could not load"}
            </h2>
            <p className="text-sm text-slate-700">{reason}</p>
            {refused && result?.security ? (
              <p className="text-xs text-slate-500">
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
              <p className="text-xs text-slate-500">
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
              aria-label="North Star pulse"
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Kpi
                label="Visitors"
                value={String(kpis?.visits ?? traffic.visits)}
                hint={`${traffic.pageviews} pageviews · ${traffic.viewsPerVisit.toFixed(2)} per visit · one count per browser session`}
                testId="stat-visits"
              />
              <Kpi
                label="Quiz complete"
                value={pctText(quizPct)}
                hint={
                  completion
                    ? `${completion.sessions} session${completion.sessions === 1 ? "" : "s"} finished${quizPct !== null && quizPct < 20 ? " · Critical" : ""}`
                    : "Quiz finishes are not recorded"
                }
                testId="stat-quiz"
                alert={quizPct !== null && quizPct < 20}
              />
              <Kpi
                label="Registered accounts"
                value={founders ? String(founders.total) : "Not tracked"}
                hint={
                  founders
                    ? `${kpis?.newFounders ?? 0} new in this window`
                    : "Profiles could not be read"
                }
                testId="stat-founders"
              />
              <Kpi
                label="Exported packages"
                value={String(exported)}
                hint={`${exported} session${exported === 1 ? "" : "s"} exported a package`}
                testId="stat-export"
              />
            </section>

            <p className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
              <span>
                {result.directory
                  ? `${result.directory.programs} checked programs are open now.`
                  : "Directory facts are not available."}
              </span>
              <span>
                {result.directory?.largestAward
                  ? `Largest single published award: $${result.directory.largestAward.toLocaleString("en-US")} (never a sum).`
                  : "No program publishes a maximum award."}
              </span>
              <span>Pageviews: {traffic.pageviews}</span>
            </p>

            {visitors ? (
              <section
                aria-label="New and returning visitors"
                data-testid="visitors-panel"
                className="space-y-1.5"
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <Kpi
                    label="Different browsers"
                    value={String(visitors.visitors)}
                    hint={`rough count of different people in the last ${days} days`}
                    testId="stat-people"
                  />
                  <Kpi
                    label="New visitors"
                    value={String(visitors.newVisitors)}
                    hint={`first seen in the last ${days} days · ${visitors.newVisits} visit${visitors.newVisits === 1 ? "" : "s"}`}
                    testId="stat-new-visitors"
                  />
                  <Kpi
                    label="Returning visitors"
                    value={String(visitors.returningVisitors)}
                    hint={`seen before this window · ${visitors.returningVisits} visit${visitors.returningVisits === 1 ? "" : "s"}`}
                    testId="stat-returning-visitors"
                  />
                </div>
                <p className="text-[11px] leading-snug text-slate-500" data-testid="visitor-note">
                  {visitors.unknownVisits
                    ? `${visitors.unknownVisits} visit${visitors.unknownVisits === 1 ? "" : "s"} in this window ${visitors.unknownVisits === 1 ? "has" : "have"} no browser id, so new or returning is not known for ${visitors.unknownVisits === 1 ? "it" : "them"}. `
                    : ""}
                  Each browser gets a random id that is saved in it. No IP address and no device
                  location are stored. The two live sites save separate browser ids, so one person
                  who visits both sites can count twice. A cleared browser or a private window also
                  gets a new id.
                </p>
              </section>
            ) : null}

            {/* The new main journey: visit, quiz, matches, account, draft. */}
            <section className={card} aria-label="Main journey">
              <h2 className="text-sm font-bold text-slate-900">
                Main journey: from visit to first draft
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                One count per browser session. Tap through the new account steps. “Opened the
                account form” and “Created an account” start recording with this release, so a zero
                for an earlier date means not tracked yet.
              </p>
              <ol className="mt-3 space-y-2" data-testid="main-journey">
                {journey.map((stage, index) => {
                  const share =
                    traffic.visits > 0 ? Math.round((stage.sessions / traffic.visits) * 100) : 0;
                  return (
                    <li key={stage.key} data-testid={`journey-${stage.key}`} className="min-w-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
                        <span className="font-semibold text-slate-800">
                          {index + 1}. {stage.label}
                        </span>
                        <span className={`text-slate-500 ${num}`}>
                          {stage.sessions} session{stage.sessions === 1 ? "" : "s"} · {share}% of
                          visits
                        </span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-teal-600"
                          style={{ width: `${Math.max(2, share)}%` }}
                        />
                      </div>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {stage.keptFromPrevious === null
                          ? "Starting point"
                          : `${stage.keptFromPrevious}% continued from the step before${stage.dropped ? ` · ${stage.dropped} stopped here` : ""}`}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* What people used and how long they stayed. */}
            <div className="grid gap-4 lg:grid-cols-2">
              <section className={card} aria-label="What people click">
                <h2 className="text-sm font-bold text-slate-900">What people click</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Every button and link click, grouped by label, page and section. No typed text or
                  form value is stored.
                </p>
                {clickUsage.length ? (
                  <div className="mt-3 overflow-x-auto" data-testid="click-usage">
                    <table className="w-full min-w-[26rem] text-left text-xs">
                      <thead>
                        <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                          <th className="py-1 font-semibold">Control</th>
                          <th className="py-1 font-semibold">Page</th>
                          <th className="py-1 text-right font-semibold">Clicks</th>
                          <th className="py-1 text-right font-semibold">Sessions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {clickUsage.slice(0, 12).map((row) => (
                          <tr key={row.key}>
                            <td className="max-w-[13rem] py-1.5 pr-2">
                              <span
                                className="block truncate font-medium text-slate-800"
                                title={row.label}
                              >
                                {row.label}
                              </span>
                              {row.area ? (
                                <span
                                  className="block truncate text-[10px] text-slate-400"
                                  title={row.area}
                                >
                                  {row.area}
                                </span>
                              ) : null}
                            </td>
                            <td
                              className="max-w-[9rem] truncate py-1.5 pr-2 text-slate-500"
                              title={row.page}
                            >
                              {row.page}
                            </td>
                            <td className={`py-1.5 text-right text-slate-600 ${num}`}>
                              {row.clicks}
                            </td>
                            <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                              {row.sessions}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {clickUsage.length > 12 ? (
                      <p className="mt-1 text-[10px] text-slate-500">
                        {clickUsage.length - 12} more controls clicked, not shown.
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500" data-testid="click-usage-empty">
                    No clicks recorded yet. Click tracking starts with this release.
                  </p>
                )}
              </section>

              <section className={card} aria-label="Time on page">
                <h2 className="text-sm font-bold text-slate-900">Time on page</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Visible time only. A hidden tab or minimized window does not count.
                </p>
                {pageTime?.recorded ? (
                  <div className="mt-3" data-testid="time-usage">
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <p className={rowLabel}>Average / visit</p>
                        <p className={`mt-0.5 text-lg font-bold text-slate-900 ${num}`}>
                          {durationText(pageTime.averageSeconds)}
                        </p>
                      </div>
                      <div>
                        <p className={rowLabel}>Visits 10s+</p>
                        <p className={`mt-0.5 text-lg font-bold text-slate-900 ${num}`}>
                          {pageTime.engagedSessions}
                        </p>
                      </div>
                      <div>
                        <p className={rowLabel}>Total time</p>
                        <p className={`mt-0.5 text-lg font-bold text-slate-900 ${num}`}>
                          {durationText(pageTime.totalSeconds)}
                        </p>
                      </div>
                    </div>
                    <table className="mt-3 w-full text-left text-xs">
                      <thead>
                        <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                          <th className="py-1 font-semibold">Page</th>
                          <th className="py-1 text-right font-semibold">Avg time</th>
                          <th className="py-1 text-right font-semibold">Visits</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pageTime.pages.slice(0, 8).map((row) => (
                          <tr key={row.page}>
                            <td
                              className="max-w-[14rem] truncate py-1.5 pr-2 text-slate-800"
                              title={row.page}
                            >
                              {row.page}
                            </td>
                            <td className={`py-1.5 text-right text-slate-600 ${num}`}>
                              {durationText(row.averageSeconds)}
                            </td>
                            <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                              {row.sessions}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500" data-testid="time-usage-empty">
                    No time recorded yet. Time tracking starts with this release.
                  </p>
                )}
              </section>
            </div>

            {changeImpacts.length ? (
              <section className={card} aria-label="Change impact">
                <h2 className="text-sm font-bold text-slate-900">Did the last change help?</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Each logged change compares stored events before and after its real start time,
                  inside the last {days} days. Rates are shown so both sides can be compared fairly.
                  Five visits on each side are needed before a change is judged.
                </p>
                <div className="mt-3 space-y-4" data-testid="change-impact">
                  {changeImpacts.map((impact) => {
                    const liveAt = impact.at;
                    return (
                      <div
                        key={impact.change.id}
                        className="rounded-xl border border-slate-200 p-3"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                          <p className="text-xs font-bold text-slate-900">{impact.change.title}</p>
                          <p className="text-[10px] uppercase tracking-wide text-slate-500">
                            {liveAt ? `Live from ${changeMoment(liveAt)}` : "Not live yet"}
                          </p>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">{impact.change.summary}</p>
                        {!liveAt ? (
                          <p
                            className="mt-2 text-[11px] font-semibold text-amber-800"
                            data-testid="change-not-live"
                          >
                            No new click or time event is stored yet. The first one sets the real
                            start time.
                          </p>
                        ) : impact.status === "collecting" ? (
                          <p className="mt-2 text-[11px] font-semibold text-amber-800">
                            Collecting data since {changeMoment(liveAt)}: {impact.afterVisits} visit
                            {impact.afterVisits === 1 ? "" : "s"} after the change so far. Check
                            again after 5 visits.
                          </p>
                        ) : impact.status === "no_before" ? (
                          <p className="mt-2 text-[11px] font-semibold text-amber-800">
                            Too few visits before this change in the selected window. Choose 30 or
                            90 days to compare with the time before it.
                          </p>
                        ) : (
                          <p className="mt-2 text-[11px] text-slate-500">
                            Before: {impact.beforeVisits} visits · After: {impact.afterVisits}{" "}
                            visits
                          </p>
                        )}
                        {liveAt ? (
                          <div className="mt-2 overflow-x-auto">
                            <table className="w-full min-w-[24rem] text-left text-xs">
                              <thead>
                                <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                                  <th className="py-1 font-semibold">Measure</th>
                                  <th className="py-1 text-right font-semibold">Before</th>
                                  <th className="py-1 text-right font-semibold">After</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {impact.metrics.map((metric) => (
                                  <tr key={metric.key}>
                                    <td className="py-1.5 pr-2 text-slate-700">{metric.label}</td>
                                    <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                                      {changeValue(metric.before, metric.unit)}
                                    </td>
                                    <td
                                      className={`py-1.5 text-right font-semibold text-slate-800 ${num}`}
                                    >
                                      {changeValue(metric.after, metric.unit)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {/* Tier 2 — where quiz visitors stop. */}
            <section className={card} aria-label="Quiz drop-off">
              <h2 className="text-sm font-bold text-slate-900">Where quiz visitors stop</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Each bar is a share of the sessions that opened the quiz. Tap a stage to see its
                questions.
              </p>
              <ol className="mt-3 space-y-2">
                {quiz.map((stage, index) => {
                  const open = openStage === stage.key;
                  const barTone =
                    stage.ofStartPct >= 60
                      ? "bg-teal-600"
                      : stage.ofStartPct >= 25
                        ? "bg-amber-500"
                        : "bg-rose-500";
                  const rows =
                    stage.key === "core"
                      ? starterQuestions
                      : stage.key === "extra"
                        ? extraQuestions
                        : [];
                  return (
                    <li key={stage.key} data-testid={`quiz-stage-${stage.key}`} className="min-w-0">
                      {index > 0 && stage.dropped ? (
                        <p className="mb-1 text-[11px] font-semibold text-amber-700">
                          {stage.dropped} lost before this stage
                        </p>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setOpenStage(open ? null : stage.key)}
                        aria-expanded={open}
                        aria-label={`${stage.label}: open the question detail`}
                        className="w-full min-w-0 rounded-lg text-left"
                      >
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="min-w-0 truncate font-semibold text-slate-800">
                            {stage.label}
                          </span>
                          <span className={`shrink-0 text-slate-500 ${num}`}>
                            {stage.sessions} · {stage.ofStartPct}%
                          </span>
                        </div>
                        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${barTone}`}
                            style={{ width: `${Math.max(2, stage.ofStartPct)}%` }}
                          />
                        </div>
                      </button>
                      {open ? (
                        <div className="mt-1.5 rounded-lg bg-slate-50 p-2.5">
                          {stage.key === "core" || stage.key === "extra" ? (
                            <QuestionBars rows={rows} />
                          ) : (
                            <p className="text-[11px] text-slate-500">
                              This stage is one action, so it has no question list.
                            </p>
                          )}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
              <p className="mt-2 text-[11px] text-slate-500">
                The question list filters this panel only. The stage numbers above stay for all
                sessions.
              </p>
            </section>

            {/* The four app stages, kept as a compact second view. */}
            <section className={card} aria-label="Application stages">
              <h2 className="text-sm font-bold text-slate-900">Application stages</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Sessions that reached each event at least once in this window.
              </p>
              <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {velocity.map((stage, index) => (
                  <li
                    key={stage.key}
                    data-testid={`velocity-${stage.key}`}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Step {index + 1}
                    </p>
                    <p className="mt-1 text-xs font-semibold leading-snug text-slate-800">
                      {stage.label}
                    </p>
                    <p className={`mt-2 text-2xl font-bold text-slate-900 ${num}`}>
                      {stage.sessions}
                    </p>
                    <p className="text-[11px] text-slate-500">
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
                        <span className={`shrink-0 text-slate-500 ${num}`}>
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

            <DraftQualityPanel quality={quality} proposals={proposals} />

            <StallPanel report={stalls} />

            <FitFeedbackPanel report={fitFeedback} />

            <WeeklyBriefPanel />

            <SiteAuditPanel />

            <FoundationReviewPanel />

            <PortalSiteScanPanel />

            <LearningPanel events={result?.events ?? []} />

            {/* Tier 3 — demand and who the founders are. */}
            <div className="grid gap-4 lg:grid-cols-2">
              <section className={card} aria-label="Grant demand leaderboard">
                <h2 className="text-sm font-bold text-slate-900">Top grant demand</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Named grants with a view, save or proposal event. Sorted by all three.
                </p>
                {demand.length ? (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full min-w-[20rem] text-left text-xs">
                      <thead>
                        <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                          <th className="py-1 font-semibold">Program</th>
                          <th className="py-1 text-right font-semibold">Views</th>
                          <th className="py-1 text-right font-semibold">Saves</th>
                          <th className="py-1 text-right font-semibold">Drafts</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {demand.slice(0, 5).map((grant) => {
                          const total = grant.views + grant.saves + grant.drafts;
                          return (
                            <tr key={grant.name}>
                              <td className="max-w-[16rem] py-1.5 pr-2 text-slate-800">
                                <span className="block truncate">{grant.name}</span>
                                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100">
                                  <span
                                    className="block h-full rounded-full bg-teal-600"
                                    style={{
                                      width: `${maxDemand > 0 ? Math.max(2, Math.round((total / maxDemand) * 100)) : 2}%`,
                                    }}
                                  />
                                </span>
                              </td>
                              <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                                {grant.views}
                              </td>
                              <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                                {grant.saves}
                              </td>
                              <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                                {grant.drafts}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">No named grant events yet.</p>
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
                  <p className="mt-2 text-xs text-slate-500">
                    Founder profiles could not be read, so no archetype is shown.
                  </p>
                )}
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <p className={rowLabel}>Readiness fields</p>
                  {founders && founders.total > 0 ? (
                    <ul className="mt-1.5 space-y-1.5">
                      {readiness.map((item) => (
                        <li key={item.key} className="min-w-0">
                          <div className="flex items-baseline justify-between gap-2 text-[11px]">
                            <span className="text-slate-700">{item.key}</span>
                            <span className={`shrink-0 text-slate-500 ${num}`}>
                              {item.count} of {founders.total}
                            </span>
                          </div>
                          <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-teal-600"
                              style={{
                                width: `${Math.max(2, Math.round((item.count / founders.total) * 100))}%`,
                              }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-500">No saved profiles yet.</p>
                  )}
                  <p className="mt-2 text-[11px] text-slate-500">
                    These are saved profile fields, not verified documents. Vault evidence: Not
                    tracked.
                  </p>
                </div>
                <p className="mt-3 text-[11px] text-slate-500">
                  {founders
                    ? `${founders.onboarded} of ${founders.total} founders finished onboarding · ${applied.started} applications started · ${applied.withNarrative} with saved narrative.`
                    : "Onboarding and application counts are not available."}
                </p>
              </section>
            </div>

            {/* Every account that signed up, with the name it gave and its trade. */}
            <section className={card} aria-label="Signups">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">Signups</h2>
                <p className="text-[11px] text-slate-500">
                  {result.signups
                    ? `${result.signups.length} account${result.signups.length === 1 ? "" : "s"} created`
                    : "Signups could not be read"}
                </p>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Every account from the auth record, newest first. The name is the one typed at
                signup; the business type is the saved profile. An account with no profile row shows
                no business type.
              </p>
              {result.signups && result.signups.length > 0 ? (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[30rem] text-left text-xs">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                        <th className="py-1 pr-2 font-semibold">Name</th>
                        <th className="py-1 pr-2 font-semibold">Email</th>
                        <th className="py-1 pr-2 font-semibold">Business type</th>
                        <th className="py-1 text-right font-semibold">Signed up</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.signups.map((signup) => {
                        const businessType =
                          signup.industry ||
                          (signup.sectorCode ? sectorName(signup.sectorCode) : "") ||
                          signup.projectName ||
                          "";
                        return (
                          <tr key={signup.id} data-testid="signup-row">
                            <td className="py-1.5 pr-2 text-slate-800">
                              {signup.name || <span className="text-slate-400">Not given</span>}
                            </td>
                            <td className="max-w-[14rem] truncate py-1.5 pr-2 text-slate-700">
                              {signup.email || "No email on the account"}
                            </td>
                            <td className="py-1.5 pr-2 text-slate-700">
                              {businessType || (
                                <span className="text-slate-400">No saved profile</span>
                              )}
                            </td>
                            <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                              {signup.createdAt
                                ? new Date(signup.createdAt).toLocaleDateString("en-US")
                                : "Not recorded"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  {result.signups
                    ? "No accounts yet."
                    : "The account list could not be read just now. Reload the page to try again."}
                </p>
              )}
            </section>

            {/* The trade and state a visitor picks before the questions. */}
            <section className={card} aria-label="Quiz interest by trade and state">
              <h2 className="text-sm font-bold text-slate-900">Who starts the quiz</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Trade and state picked in the first two steps. One count per session.
              </p>
              {setupMix && setupMix.sessions > 0 ? (
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <MixList
                    title={`Trade · ${setupMix.sessions} session${setupMix.sessions === 1 ? "" : "s"}`}
                    items={setupMix.businesses}
                    total={setupMix.sessions}
                  />
                  <MixList
                    title="State"
                    items={setupMix.states.map((item) => ({
                      key: US_STATE_OPTIONS.find(([code]) => code === item.key)?.[1] ?? item.key,
                      count: item.count,
                    }))}
                    total={setupMix.sessions}
                  />
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">
                  Not tracked yet. The next visitor who finishes the two setup steps appears here.
                </p>
              )}
            </section>

            {/* Tier 4 — where visits come from, and who finished. */}
            <section className={card} aria-label="Traffic sources">
              <h2 className="text-sm font-bold text-slate-900">Traffic sources</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                The first stored event of a session names the source. A finish means the session
                fired the quiz finish event.
              </p>
              <div className="mt-3" data-testid="traffic-by-site">
                <p className={rowLabel}>Visits by site</p>
                {siteVisits.length ? (
                  <ul className="mt-1.5 space-y-1.5">
                    {siteVisits.slice(0, 6).map((row) => (
                      <li
                        key={row.host || row.label}
                        className="flex items-baseline justify-between gap-3 text-xs"
                      >
                        <span
                          className="min-w-0 truncate text-slate-700"
                          title={row.host || row.label}
                        >
                          {row.label}
                          {row.counted && row.host ? (
                            <span className="text-slate-400"> · {row.host}</span>
                          ) : null}
                        </span>
                        <span className={`shrink-0 text-slate-500 ${num}`}>
                          {row.sessions} session{row.sessions === 1 ? "" : "s"} ·{" "}
                          {row.counted ? "counted" : "not counted"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">No visits recorded yet.</p>
                )}
                {siteVisits.length > 6 ? (
                  <p className="mt-1 text-[11px] text-slate-500">
                    {siteVisits.length - 6} more address{siteVisits.length - 6 === 1 ? "" : "es"}{" "}
                    not shown.
                  </p>
                ) : null}
                <p
                  className="mt-1.5 text-[11px] font-semibold text-slate-700"
                  data-testid="site-counted-total"
                >
                  Total counted: {traffic.visits} visit{traffic.visits === 1 ? "" : "s"} across our
                  two live sites.
                </p>
                <p className="mt-1 text-[11px] leading-snug text-slate-500">
                  Every traffic number on this page counts only visits served by our two live sites:{" "}
                  {ourSiteHosts().join(" and ")}. Visits from Lovable preview builds, other
                  addresses and visits stored before the site was recorded are listed here and are
                  not counted.
                </p>
              </div>
              {channels.length ? (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[22rem] text-left text-xs">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                        <th className="py-1 font-semibold">Source</th>
                        <th className="py-1 text-right font-semibold">Visits</th>
                        <th className="py-1 text-right font-semibold">Quiz finishes</th>
                        <th className="py-1 text-right font-semibold">Finish rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {channels.slice(0, 8).map((row) => (
                        <tr key={row.channel}>
                          <td className="max-w-[12rem] truncate py-1.5 pr-2 text-slate-800">
                            {row.channel}
                          </td>
                          <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                            {row.visits}
                          </td>
                          <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                            {row.quizFinishes}
                          </td>
                          <td className={`py-1.5 text-right text-slate-500 ${num}`}>
                            {row.finishRatePct === null ? "—" : `${row.finishRatePct}%`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">No visits recorded yet.</p>
              )}
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
