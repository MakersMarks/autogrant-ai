import { useCallback, useEffect, useState } from "react";

import { loadSiteAudit, type SiteAuditLoadResult } from "@/lib/site-audit/site-audit.functions";
import {
  SITE_AUDIT_DEFAULT_SITE_URL,
  SITE_AUDIT_ISSUE_TYPES,
  type FixedSiteAuditIssue,
  type SiteAuditIssue,
  type SiteAuditIssueType,
  type SiteAuditSeverity,
} from "@/lib/site-audit/site-audit";

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";

type Loader = (input: { data: { force?: boolean } }) => Promise<SiteAuditLoadResult>;

const load: Loader = loadSiteAudit as unknown as Loader;

const SEVERITY_TONE: Record<SiteAuditSeverity, string> = {
  critical: "border-rose-300 bg-rose-50 text-rose-800",
  warning: "border-amber-300 bg-amber-50 text-amber-800",
  info: "border-sky-300 bg-sky-50 text-sky-800",
};

const SEVERITY_LABEL: Record<SiteAuditSeverity, string> = {
  critical: "Critical",
  warning: "Warning",
  info: "Info",
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function pageHref(siteBase: string, page: string): string {
  return `${siteBase}${page.startsWith("/") ? page : `/${page}`}`;
}

function PageLink({ siteBase, page }: { siteBase: string; page: string }) {
  return (
    <a
      href={pageHref(siteBase, page)}
      target="_blank"
      rel="noreferrer noopener"
      className="font-semibold text-teal-800 underline"
    >
      {page}
    </a>
  );
}

function SeverityPill({ severity }: { severity: SiteAuditSeverity }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${SEVERITY_TONE[severity]}`}
    >
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

function IssueRow({
  issue,
  siteBase,
  showFix,
}: {
  issue: SiteAuditIssue;
  siteBase: string;
  showFix: boolean;
}) {
  const def = SITE_AUDIT_ISSUE_TYPES[issue.type as SiteAuditIssueType];
  return (
    <li className="rounded-xl border border-slate-200 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <SeverityPill severity={def.severity} />
        <span className="text-xs font-semibold text-slate-900">{def.label}</span>
      </div>
      <p className="mt-1 text-xs text-slate-700">
        <PageLink siteBase={siteBase} page={issue.page} />
        {issue.detail ? ` — ${issue.detail}` : ""}
      </p>
      {showFix ? <p className="mt-1 text-[11px] text-slate-500">Fix: {def.fix}</p> : null}
    </li>
  );
}

function FixedRow({ issue, siteBase }: { issue: FixedSiteAuditIssue; siteBase: string }) {
  const def = SITE_AUDIT_ISSUE_TYPES[issue.type as SiteAuditIssueType];
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 text-xs">
      <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
        Fixed
      </span>
      <span className="font-semibold text-slate-900">{def.label}</span>
      <span className="text-slate-700">
        <PageLink siteBase={siteBase} page={issue.page} />
      </span>
    </li>
  );
}

/**
 * The owner's automatic SEO site audit.
 *
 * It runs by itself at most once a week when the owner opens this page. The
 * panel calls the server again while a crawl is in progress, so each request
 * stays small. It only reports findings; it never edits a live page.
 */
export function SiteAuditPanel() {
  const [result, setResult] = useState<SiteAuditLoadResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState("");
  const [progress, setProgress] = useState<{ checked: number; total: number } | null>(null);

  const read = useCallback(async (force: boolean) => {
    if (force) setRunning(true);
    else setLoading(true);
    setFailure("");
    setProgress(null);
    try {
      let next = await load({ data: force ? { force: true } : {} });
      let guard = 0;
      while (next.inProgress && guard < 220) {
        guard += 1;
        setProgress({ checked: next.pagesChecked, total: next.pagesTotal });
        next = await load({ data: {} });
      }
      if (next.inProgress) {
        setFailure("The site audit is still running. Reload this page to continue.");
      }
      setResult(next);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The site audit could not be read.");
    } finally {
      setLoading(false);
      setRunning(false);
      setProgress(null);
    }
  }, []);

  useEffect(() => {
    void read(false);
  }, [read]);

  const report = result?.report ?? null;
  const siteBase = (report?.siteUrl ?? SITE_AUDIT_DEFAULT_SITE_URL).replace(/\/+$/u, "");
  const newIssues = result?.newIssues ?? [];
  const fixedIssues = result?.fixedIssues ?? [];
  const runs = result?.runs ?? [];
  const totalIssues = report
    ? report.counts.critical + report.counts.warning + report.counts.info
    : 0;
  const busy = loading || running;
  const progressText = progress
    ? `Checking the site… ${progress.checked} of ${progress.total} pages checked.`
    : "Checking the site…";

  return (
    <section className={card} aria-label="SEO site audit">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-900">SEO site audit</h2>
          <p className="mt-0.5 text-[11px] text-slate-500">
            A weekly background check of the public AutoGrant site. It checks titles, descriptions,
            headings, canonicals and links. It uses no SEO credits and no AI model.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void read(true)}
          className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 disabled:opacity-50"
        >
          {running ? "Auditing site…" : "Run audit now"}
        </button>
      </div>

      {failure ? (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {failure}
        </p>
      ) : null}
      {result?.reason ? (
        <p
          role={result.ok ? undefined : "alert"}
          className={`mt-2 text-xs ${result.ok ? "text-amber-800" : "text-red-700"}`}
        >
          {result.reason}
        </p>
      ) : null}

      {busy && (progress || !report) ? (
        <p role="status" className="mt-3 text-xs text-slate-500">
          {progress ? progressText : "Opening the latest site audit…"}
        </p>
      ) : null}

      {report ? (
        <>
          <p className="mt-2 text-[11px] text-slate-500">
            Last audit: {formatDate(report.auditedAt)} · {report.pagesCrawled} pages checked ·{" "}
            {report.sitemapUrls} URLs in sitemap ·{" "}
            {report.complete ? "crawl complete" : "stopped at the page limit"}
          </p>
          {result?.nextRunAt ? (
            <p className="mt-0.5 text-[11px] text-slate-500">
              Next automatic check: {formatDate(result.nextRunAt)}.
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <span
              data-testid="site-audit-critical"
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${SEVERITY_TONE.critical}`}
            >
              Critical: {report.counts.critical}
            </span>
            <span
              data-testid="site-audit-warning"
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${SEVERITY_TONE.warning}`}
            >
              Warnings: {report.counts.warning}
            </span>
            <span
              data-testid="site-audit-info"
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${SEVERITY_TONE.info}`}
            >
              Info: {report.counts.info}
            </span>
          </div>

          <p className="mt-2 text-xs text-slate-700">
            {result?.firstRun
              ? "First audit saved. The next run will show what changed."
              : newIssues.length
                ? `${newIssues.length} new issue${newIssues.length === 1 ? "" : "s"} since the last audit.`
                : "No new issues since the last audit."}
          </p>

          {!result?.firstRun && newIssues.length ? (
            <div className="mt-3">
              <h3 className="text-xs font-bold text-slate-900">New since the last audit</h3>
              <ul className="mt-1.5 space-y-2">
                {newIssues.map((issue) => (
                  <IssueRow key={issue.key} issue={issue} siteBase={siteBase} showFix={false} />
                ))}
              </ul>
            </div>
          ) : null}

          {fixedIssues.length ? (
            <div className="mt-3">
              <h3 className="text-xs font-bold text-slate-900">Fixed since the last audit</h3>
              <ul className="mt-1.5 space-y-1.5">
                {fixedIssues.map((issue) => (
                  <FixedRow key={issue.key} issue={issue} siteBase={siteBase} />
                ))}
              </ul>
            </div>
          ) : null}

          <div className="mt-3">
            <h3 className="text-xs font-bold text-slate-900">Open issues ({totalIssues})</h3>
            {report.issues.length ? (
              <ul className="mt-1.5 space-y-2">
                {report.issues.map((issue) => (
                  <IssueRow key={issue.key} issue={issue} siteBase={siteBase} showFix />
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-slate-500">No issues found in the last audit.</p>
            )}
            {totalIssues > report.issues.length ? (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Showing the first {report.issues.length} of {totalIssues} issues.
              </p>
            ) : null}
          </div>

          {runs.length ? (
            <div className="mt-3">
              <h3 className="text-xs font-bold text-slate-900">Recent checks</h3>
              <ul className="mt-1 space-y-1 text-[11px] text-slate-600">
                {[...runs]
                  .reverse()
                  .slice(0, 4)
                  .map((run) => (
                    <li key={run.at}>
                      {formatDate(run.at)} · {run.pages} pages · {run.critical} critical,{" "}
                      {run.warning} warnings, {run.info} info ·{" "}
                      {run.complete ? "complete" : "partial"}
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}

      {!loading && !report && !result?.reason && !failure ? (
        <p className="mt-2 text-xs text-slate-500">
          No audit yet. It runs by itself when this page opens.
        </p>
      ) : null}
    </section>
  );
}
