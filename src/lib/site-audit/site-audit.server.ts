import {
  SITE_AUDIT_DEFAULT_CHUNK_SIZE,
  SITE_AUDIT_DEFAULT_MAX_PAGES,
  SITE_AUDIT_DEFAULT_SITE_URL,
  SITE_AUDIT_META_KEY,
  compactStoredSiteAudit,
  emptySiteAuditState,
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
 */

type AdminUser = {
  id?: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

type Admin = {
  auth: {
    admin: {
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

async function adminClient(): Promise<Admin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Admin;
}

/** The public site to check. Only an operator-controlled env value can change it. */
export function siteAuditOrigin(): string {
  return process.env["SEO_AUDIT_SITE_URL"]?.trim() || SITE_AUDIT_DEFAULT_SITE_URL;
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

async function updateStoredSiteAudit(
  userId: string,
  updater: (current: StoredSiteAudit) => StoredSiteAudit,
): Promise<StoredSiteAudit> {
  const client = await adminClient();
  const { data, error } = await client.auth.admin.getUserById(userId);
  if (error) throw new Error("The site audit could not be loaded.");
  const metadata = data?.user?.user_metadata ?? {};
  const current = storedFrom(metadata);
  const next = updater(current);
  const { error: saveError } = await client.auth.admin.updateUserById(userId, {
    user_metadata: { ...metadata, [SITE_AUDIT_META_KEY]: next },
  });
  if (saveError) throw new Error("The site audit could not be saved.");
  return next;
}

/** Mark that an audit is starting, so a failed or closed run does not loop. */
export async function markSiteAuditAttempt(
  userId: string,
  attemptedAt: string,
): Promise<StoredSiteAudit> {
  return updateStoredSiteAudit(userId, (current) => ({
    ...current,
    attemptedAt,
  }));
}

/** Save a partial crawl so the next server call can continue it. */
export async function saveSiteAuditCheckpoint(
  userId: string,
  checkpoint: SiteAuditCheckpoint,
): Promise<StoredSiteAudit> {
  return updateStoredSiteAudit(userId, (current) => ({
    ...current,
    attemptedAt: checkpoint.startedAt,
    checkpoint,
  }));
}

/** Clear a failed or interrupted fingerprint run and start the retry wait. */
export async function markSiteAuditFailure(
  userId: string,
  attemptedAt: string,
): Promise<StoredSiteAudit> {
  return updateStoredSiteAudit(userId, (current) => ({
    ...current,
    attemptedAt,
    checkpoint: null,
  }));
}

/**
 * Save a completed audit. The report just before this one becomes the previous
 * snapshot, so the owner tab can say what is new and what was fixed.
 */
export async function saveSiteAuditReport(
  userId: string,
  report: SiteAuditReport,
): Promise<StoredSiteAudit> {
  return updateStoredSiteAudit(userId, (current) => {
    const old = current.report;
    const previousKeys = old ? old.issues.map((issue) => issue.key) : [];
    const next: StoredSiteAudit = {
      report,
      previousKeys,
      previousAt: old?.auditedAt ?? null,
      attemptedAt: report.auditedAt,
      runs: [...current.runs, reportSummary(report)].slice(-6),
      checkpoint: null,
    };
    return compactStoredSiteAudit(next);
  });
}

/** Run one crawl chunk, which stays inside the Worker subrequest limit. */
export async function runSiteAuditChunkNow(
  checkpoint: SiteAuditCheckpoint | null,
  now = new Date(),
): Promise<{ checkpoint: SiteAuditCheckpoint | null; report: SiteAuditReport | null }> {
  return runSiteAuditChunk({
    checkpoint,
    origin: siteAuditOrigin(),
    now,
    chunkSize: siteAuditChunkSize(),
    maxPages: siteAuditMaxPages(),
  });
}
