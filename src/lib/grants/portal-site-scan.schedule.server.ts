/**
 * One scheduled portal scan tick. The Worker cron wakes every 10 minutes; this
 * runs at most one due saved-login scan so several sites do not overlap. Each
 * run signs in with the encrypted saved login and never stores cookies. A site
 * with a weekly or monthly cadence becomes due once its interval has passed.
 */

import { portalBrowserConfigured } from "@/lib/grants/portal-browser.server";
import { findDuePortalScanConnectionForOwners } from "@/lib/grants/portal-credentials.server";
import { executePortalSiteScan } from "@/lib/grants/portal-site-scan.server";

export type ScheduledPortalScanTickResult = {
  ok: boolean;
  ran: boolean;
  reason: string;
  connectionId?: string;
  status?: "ok" | "needs_user" | "error" | "not_configured";
  saved?: number;
};

export async function runScheduledPortalSiteScanTick(
  now = new Date(),
): Promise<ScheduledPortalScanTickResult> {
  if (!portalBrowserConfigured()) {
    return { ok: false, ran: false, reason: "Portal browser is not configured." };
  }
  let due;
  try {
    due = await findDuePortalScanConnectionForOwners(now);
  } catch (error) {
    return {
      ok: false,
      ran: false,
      reason:
        error instanceof Error && error.message
          ? error.message
          : "The saved portal logins could not be read.",
    };
  }
  if (!due) return { ok: true, ran: false, reason: "No portal scan is due." };

  const report = await executePortalSiteScan({
    ownerUserId: due.userId,
    connectionId: due.id,
    now,
  });
  return {
    ok: report.ok,
    ran: true,
    reason: report.reason || report.message,
    connectionId: due.id,
    status: report.status,
    saved: report.saved,
  };
}
