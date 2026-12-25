import { useCallback, useEffect, useRef, useState } from "react";

import { listPortalLogins, savePortalLogin } from "@/lib/ai/ai.functions";
import type { PortalLoginSummary, PortalScanCadence } from "@/lib/grants/portal-browser";
import type { PortalSiteScanReport } from "@/lib/grants/portal-site-scan";
import {
  visibleBlockedQueue,
  type BlockedGrantPage,
  type GrantResearchItem,
} from "@/lib/grants/grant-page-review";
import {
  loadGrantPageReview,
  markBlockedGrantPageDone,
  runPortalSiteScan,
  setPortalScanSchedule,
  type GrantPageReviewResult,
} from "@/lib/grants/portal-site-scan.functions";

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

const loadReview = loadGrantPageReview as unknown as (input: {
  data: Record<string, never>;
}) => Promise<GrantPageReviewResult>;

const markDone = markBlockedGrantPageDone as unknown as (input: {
  data: { id: string };
}) => Promise<{ ok: boolean; reason: string; doneIds: string[] }>;

const researchLabels: Record<GrantResearchItem["kind"], string> = {
  "closed-for-good": "Closed for good",
  "closed-over-a-year": "Closed over a year",
  "due-removal": "Due for removal",
};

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
  const [loginUrl, setLoginUrl] = useState("");
  const [newScanUrl, setNewScanUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [blockedPages, setBlockedPages] = useState<BlockedGrantPage[]>([]);
  const [doneBlockedIds, setDoneBlockedIds] = useState<string[]>([]);
  const [researchItems, setResearchItems] = useState<GrantResearchItem[]>([]);
  const [reviewLoading, setReviewLoading] = useState(true);
  const [reviewError, setReviewError] = useState("");
  const [doneBusyId, setDoneBusyId] = useState("");
  const loginUrlRef = useRef<HTMLInputElement>(null);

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

  const readReview = useCallback(async () => {
    setReviewLoading(true);
    setReviewError("");
    try {
      const next = await loadReview({ data: {} });
      setBlockedPages(next.blocked);
      setDoneBlockedIds(next.doneIds);
      setResearchItems(next.research);
      if (!next.ok && next.reason) setReviewError(next.reason);
    } catch (cause) {
      setReviewError(
        cause instanceof Error ? cause.message : "The blocked-page list could not be loaded.",
      );
    } finally {
      setReviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void readReview();
  }, [readReview]);

  const fillLoginWithBlockedPage = (page: BlockedGrantPage) => {
    setNewScanUrl(page.url);
    setSaveError("");
    setSaveMessage(
      `Grant list link filled with "${page.title}". Add the site sign-in link and your login above.`,
    );
    loginUrlRef.current?.focus();
  };

  const markPageDone = async (id: string) => {
    if (doneBusyId) return;
    setReviewError("");
    setDoneBusyId(id);
    try {
      const saved = await markDone({ data: { id } });
      if (!saved.ok) {
        setReviewError(saved.reason || "AutoGrant could not save that done mark. Try again.");
        return;
      }
      setDoneBlockedIds(saved.doneIds);
    } catch (cause) {
      setReviewError(
        cause instanceof Error
          ? cause.message
          : "AutoGrant could not save that done mark. Try again.",
      );
    } finally {
      setDoneBusyId("");
    }
  };

  const saveLogin = async () => {
    if (saveBusy) return;
    setSaveError("");
    setSaveMessage("");
    if (!authorized) {
      setSaveError("Confirm that you own this portal account and may use automated access.");
      return;
    }
    if (!loginUrl.trim() || !username.trim() || !password) {
      setSaveError("Enter the sign-in page link, your email or username, and the password.");
      return;
    }
    setSaveBusy(true);
    try {
      await savePortalLogin({
        data: {
          loginUrl: loginUrl.trim(),
          ...(newScanUrl.trim() ? { scanUrl: newScanUrl.trim() } : {}),
          username: username.trim(),
          password,
        },
      });
      setPassword("");
      setLoginUrl("");
      setNewScanUrl("");
      setSaveMessage("Login saved. You can scan this site now.");
      await readLogins();
    } catch (cause) {
      setSaveError(
        cause instanceof Error ? cause.message : "AutoGrant could not save that login. Try again.",
      );
    } finally {
      setSaveBusy(false);
    }
  };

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
  const doneBlocked = new Set(doneBlockedIds);
  const remainingBlocked = blockedPages.filter((page) => !doneBlocked.has(page.id));
  const visibleBlocked = visibleBlockedQueue(blockedPages, doneBlockedIds);

  return (
    <section className={card} aria-label="Portal site scan" data-testid="portal-site-scan">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-bold text-slate-900">Portal site scan</h2>
        <p className="text-[10px] uppercase tracking-[0.14em] text-slate-500">
          Owner tool · shared directory
        </p>
      </div>
      <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
        Save one grant website login here. AutoGrant signs in, reads its grant pages and adds the
        eligible grants to the shared directory. It stops for a CAPTCHA, a verification code or a
        link to another website.
      </p>

      {loading ? <p className="mt-3 text-xs text-slate-500">Reading saved portal logins…</p> : null}
      {loadingError ? (
        <p className="mt-2 text-xs font-semibold text-rose-700" role="alert">
          {loadingError}
        </p>
      ) : null}
      {!loading && !configured ? (
        <p
          className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
          role="status"
        >
          Browser reading is off. In the site secrets, add <code>CLOUDFLARE_BROWSER_TOKEN</code> (a
          Cloudflare API token with Browser Run Edit permission) and{" "}
          <code>CLOUDFLARE_ACCOUNT_ID</code>. You can still save a login below.
        </p>
      ) : null}

      {!loading ? (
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

          <form
            className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void saveLogin();
            }}
          >
            <p className="text-xs font-bold text-slate-900">Add a portal login</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="block text-[11px] font-semibold text-slate-700">
                  Sign-in page link
                </span>
                <input
                  ref={loginUrlRef}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  required
                  value={loginUrl}
                  onChange={(event) => setLoginUrl(event.target.value)}
                  placeholder="https://.../login"
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="block text-[11px] font-semibold text-slate-700">
                  Grant list link (optional)
                </span>
                <input
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  value={newScanUrl}
                  onChange={(event) => setNewScanUrl(event.target.value)}
                  placeholder="https://.../grants"
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:text-sm"
                />
                <span className="block text-[11px] text-slate-500">
                  Leave blank to start right after sign-in.
                </span>
              </label>
              <label className="block space-y-1">
                <span className="block text-[11px] font-semibold text-slate-700">
                  Email or username
                </span>
                <input
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:text-sm"
                />
              </label>
              <label className="block space-y-1">
                <span className="block text-[11px] font-semibold text-slate-700">Password</span>
                <input
                  type="password"
                  autoComplete="off"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:text-sm"
                />
              </label>
            </div>
            <p className="text-[11px] text-slate-500">
              AutoGrant encrypts the password and never shows it again.
            </p>
            <button
              type="submit"
              disabled={saveBusy}
              className="min-h-11 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
            >
              {saveBusy ? "Saving…" : "Save login"}
            </button>
            {saveError ? (
              <p role="alert" className="text-xs font-semibold text-rose-700">
                {saveError}
              </p>
            ) : null}
            {saveMessage ? (
              <p role="status" className="text-xs font-semibold text-teal-800">
                {saveMessage}
              </p>
            ) : null}
          </form>

          <div
            className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-3"
            data-testid="blocked-grant-pages"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="text-xs font-bold text-slate-900">Blocked grant pages — next 3</h3>
              {!reviewLoading ? (
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-800">
                  {remainingBlocked.length} left
                </p>
              ) : null}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
              The daily check could not read these funder pages. Save a login for the site in the
              form above, then scan it with your saved login. Mark a page done to bring the next one
              into this list.
            </p>
            {reviewLoading ? (
              <p className="mt-3 text-xs text-slate-500">Reading blocked pages…</p>
            ) : null}
            {reviewError ? (
              <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">
                {reviewError}
              </p>
            ) : null}
            {!reviewLoading && blockedPages.length === 0 ? (
              <p className="mt-2 text-xs text-slate-600">No grant pages are blocked right now.</p>
            ) : null}
            {!reviewLoading && blockedPages.length > 0 && remainingBlocked.length === 0 ? (
              <p className="mt-2 text-xs text-slate-600">
                All blocked pages are marked done. The daily check will add new ones here.
              </p>
            ) : null}
            {!reviewLoading && visibleBlocked.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {visibleBlocked.map((page) => (
                  <li
                    key={page.id}
                    className="rounded-xl border border-amber-200/80 bg-white p-3"
                    data-testid={`blocked-page-${page.id}`}
                  >
                    <p className="text-xs font-bold text-slate-900">
                      {page.url ? (
                        <a
                          href={page.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline decoration-amber-400 underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                        >
                          {page.title}
                        </a>
                      ) : (
                        page.title
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {page.funderName ? `${page.funderName} · ` : ""}
                      {page.status === "closed" ? "Closed grant" : "Open grant"}
                      {page.checkedAt ? ` · checked ${page.checkedAt}` : ""}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-700">{page.reason}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => fillLoginWithBlockedPage(page)}
                        disabled={!page.url}
                        className="min-h-11 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                      >
                        Use this page
                      </button>
                      <button
                        type="button"
                        onClick={() => void markPageDone(page.id)}
                        disabled={doneBusyId === page.id}
                        className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                      >
                        {doneBusyId === page.id ? "Saving…" : "Mark done"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
            {!reviewLoading && remainingBlocked.length > 0 ? (
              <p className="mt-2 text-[11px] text-slate-500">
                Showing {visibleBlocked.length} of {remainingBlocked.length} left.
              </p>
            ) : null}
          </div>

          <div
            className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3"
            data-testid="grant-research-list"
          >
            <h3 className="text-xs font-bold text-slate-900">Grants to research</h3>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
              Closed for good, or closed for over a year. Rows closed for more than three years are
              removed automatically. Open a page to check whether it closed for good or plans a new
              round.
            </p>
            {!reviewLoading && researchItems.length === 0 ? (
              <p className="mt-2 text-xs text-slate-600">
                No closed grants need research right now.
              </p>
            ) : null}
            {researchItems.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {researchItems.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white p-3"
                    data-testid={`research-grant-${item.id}`}
                  >
                    <p className="text-xs font-bold text-slate-900">
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline decoration-slate-300 underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                        >
                          {item.title}
                        </a>
                      ) : (
                        item.title
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {item.funderName ? `${item.funderName} · ` : ""}
                      {researchLabels[item.kind]}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-700">{item.reason}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </>
      ) : null}

      {connections.length > 0 ? (
        <>
          <p className="mt-4 text-xs font-bold text-slate-900">Saved portals</p>
          <ul className="mt-2 space-y-3">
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
                      disabled={Boolean(busyId) || scheduleBusyId === connection.id || !authorized}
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
                      {connection.lastScanStatus === "ok" && connection.lastScanSaved !== undefined
                        ? ` · saved ${connection.lastScanSaved}`
                        : ""}
                      {connection.scanHasResume ? " · remaining pages queued" : ""}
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
            {activeReport.unreadPages > 0
              ? ` · ${activeReport.unreadPages} page${activeReport.unreadPages === 1 ? "" : "s"} left unread`
              : ""}
            {activeReport.pagesTextTrimmed > 0
              ? ` · ${activeReport.pagesTextTrimmed} page${activeReport.pagesTextTrimmed === 1 ? "" : "s"} cut at the page character cap`
              : ""}
            {activeReport.pagesFieldsTrimmed > 0
              ? ` · ${activeReport.pagesFieldsTrimmed} page${activeReport.pagesFieldsTrimmed === 1 ? "" : "s"} cut at the field cap`
              : ""}
            {activeReport.pagesLinksTrimmed > 0
              ? ` · ${activeReport.pagesLinksTrimmed} page${activeReport.pagesLinksTrimmed === 1 ? "" : "s"} cut at the link cap`
              : ""}
            {activeReport.droppedPages > 0
              ? ` · ${activeReport.droppedPages} link${activeReport.droppedPages === 1 ? "" : "s"} past the list cap`
              : ""}
            {activeReport.unreadApplyLinks > 0
              ? ` · ${activeReport.unreadApplyLinks} apply link${activeReport.unreadApplyLinks === 1 ? "" : "s"} unread`
              : ""}
            {activeReport.unreadDocumentLinks > 0
              ? ` · ${activeReport.unreadDocumentLinks} document link${activeReport.unreadDocumentLinks === 1 ? "" : "s"} unread`
              : ""}
          </p>
          {activeReport.truncated ? (
            <p className="text-[11px] font-semibold text-amber-800">
              This run reached its page or time limit. Some pages were not read.
            </p>
          ) : null}
          {activeReport.continueQueued ? (
            <p className="text-[11px] font-semibold text-teal-800">
              The remaining pages are saved. Run the scan again or let the next scheduled scan
              continue from them.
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
