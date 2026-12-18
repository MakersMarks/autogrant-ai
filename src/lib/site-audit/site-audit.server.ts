import {
  SITE_AUDIT_DEFAULT_CHUNK_SIZE,
  SITE_AUDIT_DEFAULT_MAX_PAGES,
  SITE_AUDIT_DEFAULT_SITE_URL,
  SITE_AUDIT_META_KEY,
  compactStoredSiteAudit,
  emptySiteAuditState,
  planSiteAuditRun,
  reportSummary,
  runSiteAuditChunk,
  sanitizeStoredSiteAudit,
  type SiteAuditCheckpoint,
  type SiteAuditReport,
  type StoredSiteAudit,
} from "./site-audit";

/**
 * Server-only storage and chunk runner for the owner's SEO site audit.
 *
 * The report and any in-progress checkpoint live on the owner's auth metadata,
 * like the weekly market brief. No new table is needed. Only server code
 * imports this module, so the service-role client stays out of the browser.
 *
 * A Cloudflare cron trigger wakes every 10 minutes. The audit starts when the
 * last report is 7 days old and checks one page per wake, so each invocation
 * stays inside the Workers Free 10 ms CPU and 50 subrequest limits. The next
 * tick continues the saved checkpoint.
 */

/**
 * One page per invocation keeps HTML parsing under the Workers Free 10 ms CPU
 * limit. A 55-page site finishes in about 55 ticks, about 9 hours at one wake
 * every 10 minutes, well inside the weekly window.
 */
const SITE_AUDIT_SCHEDULED_CHUNK_SIZE = 1;
const SITE_AUDIT_OWNER_PAGE_SIZE = 200;
const SITE_AUDIT_OWNER_MAX_PAGES = 10;
const SITE_AUDIT_OWNER_CACHE_MS = 60 * 60 * 1000;
const SITE_AUDIT_DEFAULT_OWNER_EMAILS = ["magoneesupport@gmail.com", "jeremiahdaniels95@gmail.com"];

type AdminUser = {
  id?: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

type Admin = {
  auth: {
    admin: {
      listUsers: (input: { page: number; perPage: number }) => Promise<{
        data?: { users?: AdminUser[] } | null;
        error?: unknown;
      }>;
      getUserById: (userId: string) => Promise<{
        data?: { user?: AdminUser | null } | null;
        error?: unknown;
      }>;
      updateUserById: (
        userId: string,
        input: { user_metadata: Record<string, unknown> },
      ) => Promise<{ error?: unknown }>;
    };
  };
};

type AuditWriteResult = {
  state: StoredSiteAudit;
  applied: boolean;
};

let ownerIdCache: { id: string; at: number } | null = null;

/** Clear the short owner-id cache. Tests call this between owner fixtures. */
export function clearSiteAuditOwnerCache(): void {
  ownerIdCache = null;
}

async function adminClient(): Promise<Admin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Admin;
}

/** The public site to check. Only an operator-controlled env value can change it. */
export function siteAuditOrigin(): string {
  return process.env["SEO_AUDIT_SITE_URL"]?.trim() || SITE_AUDIT_DEFAULT_SITE_URL;
}

function sameSiteOrigin(left: string, right: string): boolean {
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
}

function siteAuditChunkSize(): number {
  const parsed = Number.parseInt(process.env["SEO_AUDIT_CHUNK_SIZE"] ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return SITE_AUDIT_DEFAULT_CHUNK_SIZE;
  return Math.min(40, parsed);
}

function siteAuditMaxPages(): number {
  const parsed = Number.parseInt(process.env["SEO_AUDIT_MAX_PAGES"] ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return SITE_AUDIT_DEFAULT_MAX_PAGES;
  return Math.min(200, parsed);
}

function storedFrom(metadata: Record<string, unknown> | null | undefined): StoredSiteAudit {
  return sanitizeStoredSiteAudit(metadata?.[SITE_AUDIT_META_KEY]);
}

export async function readStoredSiteAudit(userId: string): Promise<StoredSiteAudit> {
  try {
    const client = await adminClient();
    const { data, error } = await client.auth.admin.getUserById(userId);
    if (error) return emptySiteAuditState();
    return storedFrom(data?.user?.user_metadata);
  } catch {
    return emptySiteAuditState();
  }
}

/**
 * Apply a guarded metadata update. Returning null from the updater means a
 * newer writer already won, so this writer leaves the stored state untouched.
 */
async function updateStoredSiteAudit(
  userId: string,
  updater: (current: StoredSiteAudit) => StoredSiteAudit | null,
): Promise<AuditWriteResult> {
  const client = await adminClient();
  const { data, error } = await client.auth.admin.getUserById(userId);
  if (error) throw new Error("The site audit could not be loaded.");
  const metadata = data?.user?.user_metadata ?? {};
  const current = storedFrom(metadata);
  const next = updater(current);
  if (!next) return { state: current, applied: false };
  const { error: saveError } = await client.auth.admin.updateUserById(userId, {
    user_metadata: { ...metadata, [SITE_AUDIT_META_KEY]: next },
  });
  if (saveError) throw new Error("The site audit could not be saved.");
  return { state: next, applied: true };
}

/** Mark that an audit is starting, without moving a newer attempt backwards. */
export async function markSiteAuditAttempt(
  userId: string,
  attemptedAt: string,
): Promise<AuditWriteResult> {
  return updateStoredSiteAudit(userId, (current) => {
    const existing = current.attemptedAt ? Date.parse(current.attemptedAt) : Number.NaN;
    const incoming = Date.parse(attemptedAt);
    if (Number.isFinite(existing) && Number.isFinite(incoming) && existing > incoming) {
      return null;
    }
    return { ...current, attemptedAt };
  });
}

/**
 * Save a partial crawl unless a newer run already advanced or finished.
 * A stale writer cannot overwrite a newer checkpoint or resurrect one after
 * the final report was saved.
 */
export async function saveSiteAuditCheckpoint(
  userId: string,
  checkpoint: SiteAuditCheckpoint,
): Promise<AuditWriteResult> {
  return updateStoredSiteAudit(userId, (current) => {
    const incomingAt = Date.parse(checkpoint.startedAt);
    if (!Number.isFinite(incomingAt)) return null;
    if (current.checkpoint) {
      const existingAt = Date.parse(current.checkpoint.startedAt);
      if (Number.isFinite(existingAt) && existingAt > incomingAt) return null;
      if (existingAt === incomingAt && current.checkpoint.fetchedCount >= checkpoint.fetchedCount) {
        return null;
      }
    }
    const reportAt = current.report ? Date.parse(current.report.auditedAt) : Number.NaN;
    if (Number.isFinite(reportAt) && reportAt >= incomingAt) return null;
    return {
      ...current,
      attemptedAt: checkpoint.startedAt,
      checkpoint,
    };
  });
}

/**
 * Clear a failed run only when it still owns the current checkpoint and no
 * newer report exists. This keeps a stale failure from wiping a fresh state.
 */
export async function markSiteAuditFailure(
  userId: string,
  attemptedAt: string,
  runStartedAt: string | null = null,
): Promise<AuditWriteResult> {
  return updateStoredSiteAudit(userId, (current) => {
    const runAt = runStartedAt ? Date.parse(runStartedAt) : Number.NaN;
    if (current.report) {
      const reportAt = Date.parse(current.report.auditedAt);
      if (Number.isFinite(reportAt) && (!Number.isFinite(runAt) || reportAt >= runAt)) {
        return null;
      }
    }
    if (current.checkpoint && (!runStartedAt || current.checkpoint.startedAt !== runStartedAt)) {
      return null;
    }
    const failAt = Date.parse(attemptedAt);
    const existingReportAt = current.report ? Date.parse(current.report.auditedAt) : Number.NaN;
    if (
      Number.isFinite(failAt) &&
      Number.isFinite(existingReportAt) &&
      existingReportAt >= failAt
    ) {
      return null;
    }
    return { ...current, attemptedAt, checkpoint: null };
  });
}

/**
 * Save a completed audit. The report just before this one becomes the previous
 * snapshot, so the owner tab can say what is new and what was fixed. A stale
 * report from a duplicate or overlapping run is rejected.
 */
export async function saveSiteAuditReport(
  userId: string,
  report: SiteAuditReport,
  runStartedAt: string | null = null,
): Promise<AuditWriteResult> {
  return updateStoredSiteAudit(userId, (current) => {
    const reportAt = Date.parse(report.auditedAt);
    if (!Number.isFinite(reportAt)) return null;
    const runAt = runStartedAt ? Date.parse(runStartedAt) : Number.NaN;
    if (current.report) {
      const oldAt = Date.parse(current.report.auditedAt);
      if (Number.isFinite(oldAt) && oldAt >= reportAt) return null;
      // A report from this run or a newer run already finished.
      if (Number.isFinite(runAt) && Number.isFinite(oldAt) && oldAt >= runAt) return null;
    }
    if (current.checkpoint) {
      const checkpointAt = Date.parse(current.checkpoint.startedAt);
      if (Number.isFinite(checkpointAt) && Number.isFinite(runAt) && checkpointAt > runAt) {
        return null;
      }
    }
    const old = current.report;
    // A report from a different site is not a previous snapshot: its issues
    // must not read as fixed on this site, and its run history stays out.
    const sameSite = old ? sameSiteOrigin(old.siteUrl, report.siteUrl) : false;
    const previousKeys = sameSite && old ? old.issues.map((issue) => issue.key) : [];
    const summary = reportSummary(report);
    const next: StoredSiteAudit = {
      report,
      previousKeys,
      previousAt: sameSite && old ? old.auditedAt : null,
      attemptedAt: report.auditedAt,
      runs: sameSite ? [...current.runs, summary].slice(-6) : [summary],
      checkpoint: null,
    };
    return compactStoredSiteAudit(next);
  });
}

/** Run one crawl chunk, which stays inside the Worker subrequest limit. */
export async function runSiteAuditChunkNow(
  checkpoint: SiteAuditCheckpoint | null,
  now = new Date(),
  chunkSize?: number,
): Promise<{ checkpoint: SiteAuditCheckpoint | null; report: SiteAuditReport | null }> {
  return runSiteAuditChunk({
    checkpoint,
    origin: siteAuditOrigin(),
    now,
    chunkSize: chunkSize ?? siteAuditChunkSize(),
    maxPages: siteAuditMaxPages(),
  });
}

export type OwnerSiteAuditStep = {
  state: StoredSiteAudit;
  ran: boolean;
  reason: string;
  inProgress: boolean;
  pagesChecked: number;
  pagesTotal: number;
  failed: boolean;
};

function stateProgress(state: StoredSiteAudit): {
  inProgress: boolean;
  pagesChecked: number;
  pagesTotal: number;
} {
  if (state.checkpoint) {
    return {
      inProgress: true,
      pagesChecked: state.checkpoint.fetchedCount,
      pagesTotal: Object.keys(state.checkpoint.known).length,
    };
  }
  return {
    inProgress: false,
    pagesChecked: state.report?.pagesCrawled ?? 0,
    pagesTotal: state.report?.pagesCrawled ?? 0,
  };
}

/**
 * One audit step for the owner account: start a due run, continue a saved
 * checkpoint, or return the fresh/waiting state. Both the owner page and the
 * cron trigger use this so the schedule and storage rules stay the same.
 */
export async function runOwnerSiteAuditStep(
  userId: string,
  options: { force?: boolean; now?: Date; chunkSize?: number } = {},
): Promise<OwnerSiteAuditStep> {
  const now = options.now ?? new Date();
  let state = await readStoredSiteAudit(userId);

  // A saved crawl or report from another site address never blocks this site.
  const origin = siteAuditOrigin();
  let droppedOtherSiteRun = false;
  if (state.checkpoint && !sameSiteOrigin(state.checkpoint.origin, origin)) {
    state = { ...state, checkpoint: null };
    droppedOtherSiteRun = true;
  }
  const reportMatchesSite = state.report ? sameSiteOrigin(state.report.siteUrl, origin) : false;
  // The old site's report or failed attempt never starts a wait on this site.
  const ignoreAttempt = droppedOtherSiteRun || (state.report !== null && !reportMatchesSite);

  // A saved checkpoint means a run was interrupted. Finish it first, whatever
  // the weekly schedule or cooldown says.
  if (!state.checkpoint) {
    const plan = planSiteAuditRun({
      report: reportMatchesSite ? state.report : null,
      attemptedAt: ignoreAttempt ? null : state.attemptedAt,
      force: options.force === true,
      now: now.getTime(),
    });
    if (plan.action === "return_fresh") {
      return {
        state,
        ran: false,
        reason: "",
        inProgress: false,
        pagesChecked: state.report?.pagesCrawled ?? 0,
        pagesTotal: state.report?.pagesCrawled ?? 0,
        failed: false,
      };
    }
    if (plan.action === "wait") {
      return {
        state,
        ran: false,
        reason: plan.reason,
        inProgress: false,
        pagesChecked: 0,
        pagesTotal: 0,
        failed: false,
      };
    }
    try {
      const marked = (await markSiteAuditAttempt(userId, now.toISOString())).state;
      // Keep the in-memory drop when the stored state still holds another
      // site's checkpoint.
      state = droppedOtherSiteRun ? { ...marked, checkpoint: null } : marked;
    } catch {
      // A failed marker is not worth losing the run over.
    }
  }

  const runStartedAt = state.checkpoint?.startedAt ?? now.toISOString();
  try {
    const result = await runSiteAuditChunkNow(state.checkpoint ?? null, now, options.chunkSize);
    if (result.report) {
      const saved = await saveSiteAuditReport(userId, result.report, runStartedAt);
      if (!saved.applied) {
        return {
          state: saved.state,
          ran: false,
          reason: "",
          ...stateProgress(saved.state),
          failed: false,
        };
      }
      return {
        state: saved.state,
        ran: true,
        reason: "",
        inProgress: false,
        pagesChecked: result.report.pagesCrawled,
        pagesTotal: result.report.pagesCrawled,
        failed: false,
      };
    }
    if (result.checkpoint) {
      const saved = await saveSiteAuditCheckpoint(userId, result.checkpoint);
      if (!saved.applied) {
        return {
          state: saved.state,
          ran: false,
          reason: "",
          ...stateProgress(saved.state),
          failed: false,
        };
      }
      return {
        state: saved.state,
        ran: true,
        reason: "",
        inProgress: true,
        pagesChecked: result.checkpoint.fetchedCount,
        pagesTotal: Object.keys(result.checkpoint.known).length,
        failed: false,
      };
    }
    throw new Error("The site audit did not return a result.");
  } catch (error) {
    let failureApplied = true;
    try {
      const marked = await markSiteAuditFailure(userId, now.toISOString(), runStartedAt);
      state = marked.state;
      failureApplied = marked.applied;
    } catch {
      // Keep the old state if the retry marker cannot be saved.
    }
    const message =
      error instanceof Error && error.message
        ? error.message
        : "The site audit could not run. Try again later.";
    return {
      state,
      ran: false,
      reason: failureApplied ? message : "",
      ...stateProgress(state),
      failed: failureApplied,
    };
  }
}

/** Emails that count as owners, in the order used to pick the audit account. */
function ownerPriorityEmails(preferred: string, configured: readonly string[]): string[] {
  return [
    ...new Set([
      ...(preferred ? [preferred] : []),
      ...SITE_AUDIT_DEFAULT_OWNER_EMAILS,
      ...configured,
    ]),
  ];
}

/**
 * Find the one owner account the background audit and owner panel share.
 *
 * `SEO_AUDIT_OWNER_ID` can pin the account. Otherwise the configured owner
 * inbox wins when it is a real owner, then the fixed owner order. The lookup
 * is cached in the isolate for an hour so idle cron ticks skip `listUsers`.
 */
export async function findSiteAuditOwnerUserId(now = Date.now()): Promise<string | null> {
  if (ownerIdCache && now - ownerIdCache.at < SITE_AUDIT_OWNER_CACHE_MS) {
    return ownerIdCache.id;
  }

  const { isOwnerEmail } = await import("@/lib/analytics/learning.server");
  const client = await adminClient();

  const pinned = (process.env["SEO_AUDIT_OWNER_ID"] ?? "").trim();
  if (pinned) {
    const { data, error } = await client.auth.admin.getUserById(pinned);
    const email = String(data?.user?.email ?? "")
      .trim()
      .toLowerCase();
    if (!error && data?.user?.id && isOwnerEmail(email)) {
      ownerIdCache = { id: pinned, at: now };
      return pinned;
    }
  }

  const preferred = (process.env["ANALYTICS_OWNER_EMAIL"] ?? "").trim().toLowerCase();
  const configured = (process.env["ANALYTICS_OWNER_EMAILS"] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const priority = ownerPriorityEmails(preferred, configured);
  const matches = new Map<string, string>();
  let fallback: string | null = null;

  for (let page = 1; page <= SITE_AUDIT_OWNER_MAX_PAGES; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({
      page,
      perPage: SITE_AUDIT_OWNER_PAGE_SIZE,
    });
    if (error) throw new Error("The owner account could not be read.");
    const users = data?.users ?? [];
    for (const user of users) {
      if (!user.id) continue;
      const email = String(user.email ?? "")
        .trim()
        .toLowerCase();
      if (!isOwnerEmail(email)) continue;
      if (!matches.has(email)) matches.set(email, user.id);
      if (!fallback) fallback = user.id;
    }
    if (users.length < SITE_AUDIT_OWNER_PAGE_SIZE) break;
  }

  let selected: string | null = null;
  for (const email of priority) {
    const id = matches.get(email);
    if (id) {
      selected = id;
      break;
    }
  }
  if (!selected) selected = fallback;
  if (selected) ownerIdCache = { id: selected, at: now };
  return selected;
}

export type ScheduledSiteAuditResult = {
  ok: boolean;
  ran: boolean;
  inProgress: boolean;
  reason: string;
  ownerFound: boolean;
  pagesChecked: number;
  pagesTotal: number;
};

/**
 * One Cloudflare cron tick. It starts the weekly audit in the background
 * without the owner page open, and does one page per tick.
 */
export async function runScheduledSiteAuditTick(
  now = new Date(),
): Promise<ScheduledSiteAuditResult> {
  let userId: string | null;
  try {
    userId = await findSiteAuditOwnerUserId(now.getTime());
  } catch (error) {
    return {
      ok: false,
      ran: false,
      inProgress: false,
      reason:
        error instanceof Error && error.message
          ? error.message
          : "The owner account could not be read.",
      ownerFound: false,
      pagesChecked: 0,
      pagesTotal: 0,
    };
  }
  if (!userId) {
    return {
      ok: false,
      ran: false,
      inProgress: false,
      reason: "No owner account was found for the background site audit.",
      ownerFound: false,
      pagesChecked: 0,
      pagesTotal: 0,
    };
  }

  const step = await runOwnerSiteAuditStep(userId, {
    force: false,
    now,
    chunkSize: SITE_AUDIT_SCHEDULED_CHUNK_SIZE,
  });
  return {
    ok: !step.failed,
    ran: step.ran,
    inProgress: step.inProgress,
    reason: step.reason,
    ownerFound: true,
    pagesChecked: step.pagesChecked,
    pagesTotal: step.pagesTotal,
  };
}
