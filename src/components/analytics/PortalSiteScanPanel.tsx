import { useCallback, useEffect, useState } from "react";

import { listPortalLogins } from "@/lib/ai/ai.functions";
import type { PortalLoginSummary, PortalScanCadence } from "@/lib/grants/portal-browser";
import type { PortalSiteScanReport } from "@/lib/grants/portal-site-scan";
import { runPortalSiteScan, setPortalScanSchedule } from "@/lib/grants/portal-site-scan.functions";

/**
 * The owner's site scan tool.
 *
 * One saved portal login opens a grant website. AutoGrant reads the grant
 * pages on that same site and adds only the rows that pass the shared feed
 * rules: open now, non-dilutive, draftable, free to enter and open to a
 * for-profit business. Logins, cookies and account text are never shared.
 */

const card =
  "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5";

type LoginList = {
  configured: boolean;
  isOwner: boolean;
  connections: PortalLoginSummary[];
};

const loadLogins = listPortalLogins as unknown as (input: {
  data: Record<string, never>;
}) => Promise<LoginList>;

function formatScanDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function PortalSiteScanPanel() {
  const [connections, setConnections] = useState<PortalLoginSummary[]>([]);
  const [configured, setConfigured] = useState(true);
  const [scanUrls, setScanUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadingError, setLoadingError] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [scheduleBusyId, setScheduleBusyId] = useState("");
  const [error, setError] = useState("");
  const [report, setReport] = useState<PortalSiteScanReport | null>(null);
  const [reportLoginId, setReportLoginId] = useState("");

  const readLogins = useCallback(async () => {
    setLoading(true);
    setLoadingError("");
    try {
      const saved = await loadLogins({ data: {} });
      setConnections(saved.connections);
      setConfigured(Boolean(saved.configured));
      setScanUrls(
        Object.fromEntries(
          saved.connections.map((connection) => [connection.id, connection.scanUrl ?? ""]),
        ),
      );
    } catch (cause) {
      setLoadingError(
        cause instanceof Error ? cause.message : "Saved portal logins could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void readLogins();
  }, [readLogins]);

  const scan = async (connectionId: string) => {
    if (busyId) return;
    setError("");
    setReport(null);
    setReportLoginId(connectionId);
    if (!authorized) {
      setError("Confirm that you own this portal account and may use automated access.");
      return;
    }
    setBusyId(connectionId);
    try {
      const next = await runPortalSiteScan({
        data: {
          connectionId,
          scanUrl: (scanUrls[connectionId] ?? "").trim(),
        },
      });
      setReport(next);
      if (!next.ok) setError(next.reason || next.message);
      await readLogins();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "AutoGrant could not scan that site. Check the login and try again.",
      );
    } finally {
      setBusyId("");
    }
  };

  const updateSchedule = async (connectionId: string, cadence: PortalScanCadence) => {
    if (busyId || scheduleBusyId) return;
    setError("");
    if (!authorized) {
      setError("Confirm that you own these portal accounts and may use automated access.");
      return;
    }
    setScheduleBusyId(connectionId);
    try {
      const saved = await setPortalScanSchedule({
        data: {
          connectionId,
          cadence,
          scanUrl: (scanUrls[connectionId] ?? "").trim(),
        },
      });
      if (!saved.ok || !saved.connection) {
        setError(saved.reason || "AutoGrant could not save that scan schedule. Try again.");
        return;
      }
      const connection = saved.connection;
      setConnections((current) =>
        current.map((entry) => (entry.id === connectionId ? connection : entry)),
      );
      setScanUrls((current) => ({
        ...current,
        [connectionId]: connection.scanUrl ?? "",
      }));
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "AutoGrant could not save that scan schedule. Try again.",
      );
    } finally {
      setScheduleBusyId("");
    }
  };

  const activeReport = reportLoginId ? report : null;

  return (
    <section className={card} aria-label="Portal site scan" data-testid="portal-site-scan">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-bold text-slate-900">Portal site scan</h2>
        <p className="text-[10px] uppercase tracking-[0.14em] text-slate-500">
          Owner tool · shared directory
        </p>
      </div>
      <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
        One saved portal login opens a grant website. AutoGrant reads the grant pages on that same
        site and adds the eligible ones to the shared directory for all users. It stops for a
        CAPTCHA, a verification code or a link to another website.
      </p>
      <p className="mt-1 text-[11px] leading-snug text-slate-500">
        A grant is added only when the page shows an amount, an open or rolling window, a
        for-profit eligibility rule and no application fee. Loans, equity and nonprofit-only
        programs stay out.
      </p>
      <p className="mt-1 text-[11px] leading-snug text-slate-500">
        Set Weekly or Monthly to run the scan again on its own. AutoGrant signs in with the saved
        login each time. It still stops at a CAPTCHA or code.
      </p>

      {loading ? <p className="mt-3 text-xs text-slate-500">Reading saved portal logins…</p> : null}
      {loadingError ? (
        <p className="mt-2 text-xs font-semibold text-rose-700" role="alert">
          {loadingError}
        </p>
      ) : null}
      {!loading && !configured ? (
        <p className="mt-2 text-xs font-semibold text-amber-800" role="status">
          Browser reading is not switched on yet. Add the browser token in the site secrets.
        </p>
      ) : null}

      {!loading && connections.length === 0 ? (
        <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          No portal login is saved yet. Open a grant&apos;s portal reader in the studio and save the
          owner login there. Then come back here to scan the whole site.
        </p>
      ) : null}

      {connections.length > 0 ? (
        <>
          <label className="mt-3 flex items-start gap-2 text-[11px] text-slate-700">
            <input
              type="checkbox"
              checked={authorized}
              onChange={(event) => setAuthorized(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>I own these portal accounts and may use automated access.</span>
          </label>

          <ul className="mt-3 space-y-3">
            {connections.map((connection) => {
              const busy = busyId === connection.id;
              return (
                <li
                  key={connection.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                  data-testid={`portal-scan-connection-${connection.id}`}
                >
                  <p className="text-xs font-bold text-slate-900">{connection.hostLabel}</p>
                  <p className="text-[11px] text-slate-500">{connection.usernameHint}</p>
                  <label className="mt-2 block space-y-1">
                    <span className="block text-[11px] font-semibold text-slate-700">
                      Grant list link (optional)
                    </span>
                    <input
                      type="url"
                      inputMode="url"
                      autoComplete="off"
                      value={scanUrls[connection.id] ?? ""}
                      onChange={(event) =>
                        setScanUrls((current) => ({
                          ...current,
                          [connection.id]: event.target.value,
                        }))
                      }
                      placeholder="https://.../grants"
                      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:text-sm"
                    />
                    <span className="block text-[11px] text-slate-500">
                      Start on the grants page. Leave blank to start right after sign-in.
                    </span>
                  </label>
                  <label className="mt-2 block space-y-1">
                    <span className="block text-[11px] font-semibold text-slate-700">
                      Automatic scan
                    </span>
                    <select
                      value={connection.scanCadence}
                      onChange={(event) =>
                        void updateSchedule(connection.id, event.target.value as PortalScanCadence)
                      }
                      disabled={
                        Boolean(busyId) || scheduleBusyId === connection.id || !authorized
                      }
                      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:text-sm"
                    >
                      <option value="off">Off</option>
                      <option value="weekly">Every week</option>
                      <option value="monthly">Every month</option>
                    </select>
                    <span className="block text-[11px] text-slate-500">
                      AutoGrant signs in with the saved login each time. It still stops at a CAPTCHA
                      or code.
                    </span>
                  </label>
                  {connection.scanCadence !== "off" ? (
                    <p className="mt-1.5 text-[11px] text-slate-600">
                      {connection.scanNextAt
                        ? `Next check: ${formatScanDate(connection.scanNextAt)}`
                        : "Automatic scan is on."}
                      {connection.lastScanAt
                        ? ` · Last scan: ${formatScanDate(connection.lastScanAt)}`
                        : ""}
                      {connection.lastScanStatus === "ok" &&
                      connection.lastScanSaved !== undefined
                        ? ` · saved ${connection.lastScanSaved}`
                        : ""}
                    </p>
                  ) : null}
                  {connection.scanCadence !== "off" &&
                  connection.lastScanStatus &&
                  connection.lastScanStatus !== "ok" ? (
                    <p className="mt-1 text-[11px] font-semibold text-amber-800" role="status">
                      Last scan did not finish:{" "}
                      {connection.lastScanMessage || "check the saved login."}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    disabled={Boolean(busyId) || !configured}
                    onClick={() => void scan(connection.id)}
                    className="mt-2 min-h-11 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                  >
                    {busy ? "Scanning site…" : "Scan whole site"}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      {error ? (
        <p className="mt-3 text-xs font-semibold text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      {activeReport && activeReport.ok ? (
        <div className="mt-4 space-y-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
          <p role="status" className="text-xs font-semibold text-teal-900">
            {activeReport.message}
          </p>
          <p className="text-[11px] text-slate-600">
            {activeReport.pagesVisited} page{activeReport.pagesVisited === 1 ? "" : "s"} read ·{" "}
            {activeReport.linksFound} grant link{activeReport.linksFound === 1 ? "" : "s"} found ·{" "}
            {activeReport.saved} grant{activeReport.saved === 1 ? "" : "s"} saved
          </p>
          {activeReport.truncated ? (
            <p className="text-[11px] font-semibold text-amber-800">
              This run reached its page or time limit. Some pages were not read.
            </p>
          ) : null}
          {activeReport.admitted.length > 0 ? (
            <div>
              <p className="text-[11px] font-semibold text-slate-700">Added or updated</p>
              <ul className="mt-1 space-y-1.5">
                {activeReport.admitted.map((grant) => (
                  <li
                    key={grant.id}
                    className="rounded-lg border border-teal-200/70 bg-white p-2 text-[11px]"
                    data-testid="portal-scan-added"
                  >
                    <p className="font-semibold text-slate-900">{grant.title}</p>
                    <p className="text-slate-500">
                      {grant.funder} · {grant.amountText} ·{" "}
                      {grant.deadline === "Rolling" ? "Rolling" : grant.deadline}
                    </p>
                    <a
                      href={grant.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-block font-semibold text-teal-800 underline"
                    >
                      Read the page
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-[11px] text-slate-600">
              No page passed all of the shared directory rules.
            </p>
          )}
          {activeReport.skipped.length > 0 ? (
            <details>
              <summary className="min-h-11 cursor-pointer py-2 text-[11px] font-semibold text-slate-700 sm:min-h-0">
                Not added ({activeReport.skipped.length})
              </summary>
              <ul className="space-y-1.5">
                {activeReport.skipped.map((item, index) => (
                  <li
                    key={`${item.url}-${index}`}
                    className="rounded-lg border border-slate-200 bg-white p-2 text-[11px]"
                  >
                    <p className="font-semibold text-slate-800">{item.title}</p>
                    <p className="text-slate-600">{item.reason}</p>
                    {item.url ? (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 inline-block break-all text-slate-500 underline"
                      >
                        {item.url}
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
