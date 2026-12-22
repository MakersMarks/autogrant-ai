/**
 * Run one owner portal site scan, whether the owner started it or the
 * scheduled worker did. The browser stops on a CAPTCHA, one-time code or lost
 * sign-in; the result is saved on the connection so the owner can see the last
 * outcome and the next due date. No cookie or browser session is stored.
 */

import {
  buildPortalScanSiteGrantRows,
  type PortalSiteScanReport,
} from "@/lib/grants/portal-site-scan";

type SiteGrantsAdmin = {
  from: (table: string) => {
    upsert: (
      rows: Record<string, unknown>[],
      options: { onConflict: string },
    ) => Promise<{ error?: { message?: string } | null }>;
  };
};

function emptyReport(
  status: PortalSiteScanReport["status"],
  message: string,
  pageUrl?: string,
): PortalSiteScanReport {
  return {
    ok: false,
    reason: message,
    status,
    message,
    pagesVisited: 0,
    linksFound: 0,
    truncated: false,
    saved: 0,
    admitted: [],
    skipped: [],
    ...(pageUrl ? { pageUrl } : {}),
  };
}

async function readAccountEmail(userId: string): Promise<string> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    return String(data?.user?.email ?? "").trim();
  } catch {
    return "";
  }
}

export async function executePortalSiteScan(input: {
  ownerUserId: string;
  ownerEmail?: string | undefined;
  connectionId: string;
  scanUrl?: string | undefined;
  now?: Date | undefined;
}): Promise<PortalSiteScanReport> {
  const now = input.now ?? new Date();
  const { claimPortalLogin, recordPortalScanOutcome } = await import(
    "@/lib/grants/portal-credentials.server"
  );
  const recordOutcome = (report: PortalSiteScanReport) =>
    recordPortalScanOutcome(input.ownerUserId, input.connectionId, {
      status: report.status,
      message: report.message || report.reason,
      saved: report.saved,
      at: now.toISOString(),
    }).catch(() => undefined);
  const { portalBrowserConfigured, runPortalSiteScan: runScan } = await import(
    "@/lib/grants/portal-browser.server"
  );
  if (!portalBrowserConfigured()) {
    const report = emptyReport(
      "not_configured",
      "The portal browser reader is not switched on yet. Add a Cloudflare API token with Browser Run Edit permission as CLOUDFLARE_BROWSER_TOKEN in the site secrets.",
    );
    await recordOutcome(report);
    return report;
  }
  let secret;
  try {
    secret = await claimPortalLogin(
      input.ownerUserId,
      input.connectionId,
      input.scanUrl !== undefined ? { scanUrl: input.scanUrl } : undefined,
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "AutoGrant could not use that saved portal login. Save it again.";
    if (/wait a few seconds/iu.test(message)) return emptyReport("error", message);
    const report = emptyReport("needs_user", message);
    await recordOutcome(report);
    return report;
  }

  const ownerEmail = (input.ownerEmail ?? "").trim() || (await readAccountEmail(input.ownerUserId));
  const result = await runScan(secret);
  let report: PortalSiteScanReport;
  if (result.status !== "ok") {
    report = emptyReport(result.status, result.message, result.pageUrl);
  } else {
    const privateTerms = [secret.username, ownerEmail].filter((term) => term.trim().length >= 4);
    const outcome = buildPortalScanSiteGrantRows({
      pages: result.pages,
      now,
      privateTerms,
    });
    let saved = 0;
    let saveError = "";
    if (outcome.rows.length > 0) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const db = supabaseAdmin as unknown as SiteGrantsAdmin;
      const { error } = await db.from("site_grants").upsert(outcome.rows, { onConflict: "id" });
      if (error) saveError = error.message || "The directory row could not be saved.";
      else saved = outcome.rows.length;
    }
    const limitNote = result.truncated
      ? " This run reached its page or time limit, so some pages were not read."
      : "";
    if (saveError) {
      report = {
        ok: false,
        reason: `The site was read, but the shared directory could not save the grants: ${saveError}`,
        status: "error",
        message: `The site was read, but the shared directory could not save the grants: ${saveError}`,
        pagesVisited: result.pagesVisited,
        linksFound: result.linksFound,
        truncated: result.truncated,
        saved: 0,
        admitted: outcome.admitted,
        skipped: outcome.skipped,
      };
    } else {
      const savedNote =
        saved > 0
          ? ` Saved ${saved} eligible grant${saved === 1 ? "" : "s"} to the shared directory.`
          : " No eligible grant was added.";
      report = {
        ok: true,
        reason: "",
        status: "ok",
        message: `${result.message}${savedNote}${limitNote}`,
        pagesVisited: result.pagesVisited,
        linksFound: result.linksFound,
        truncated: result.truncated,
        saved,
        admitted: outcome.admitted,
        skipped: outcome.skipped,
      };
    }
  }

  await recordOutcome(report);
  return report;
}
