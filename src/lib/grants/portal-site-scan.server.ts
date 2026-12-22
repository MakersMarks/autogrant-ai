/**
 * Run one owner portal site scan, whether the owner started it or the
 * scheduled worker did. The browser stops on a CAPTCHA, one-time code or lost
 * sign-in; the result is saved on the connection so the owner can see the last
 * outcome and the next due date. No cookie or browser session is stored.
 */

import {
  buildPortalScanSiteGrantRows,
  buildPublicApplicationPage,
  buildPublicDocumentPage,
  pageLooksLikeListing,
  PORTAL_SITE_SCAN_MAX_FIELDS,
  PORTAL_SITE_SCAN_MAX_LINKS,
  PORTAL_SITE_SCAN_MAX_TEXT,
  type PortalSiteScanPage,
  type PortalSiteScanReport,
  type PortalSiteScanResume,
  type PortalSiteScanStopReason,
} from "@/lib/grants/portal-site-scan";
import {
  isPortalScanBlockedReason,
  PORTAL_SCAN_QUEUE_ITEM_LIMIT,
  PORTAL_SCAN_STOP_MESSAGES,
} from "@/lib/grants/portal-scan-coverage";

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
    unreadPages: 0,
    droppedPages: 0,
    stopReason: "",
    pagesTextTrimmed: 0,
    pagesFieldsTrimmed: 0,
    pagesLinksTrimmed: 0,
    unreadApplyLinks: 0,
    unreadDocumentLinks: 0,
    continueQueued: false,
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

const MAX_PUBLIC_FORM_READS = 3;
const MAX_PUBLIC_DOCUMENT_READS = 5;
/** One long list can take two Browser Run sessions (up to 120 pages, 220 s). */
const MAX_SITE_SCAN_ROUNDS = 2;

type PublicLink = { url: string; text: string };
type PublicLinkTarget = { links: PublicLink[]; parentUrl: string; grantTitle?: string };

/**
 * Read public linked pages without the saved login. Links are tried in page
 * order, https only and once each; reads stay within maxReads and the rest are
 * counted as unread so the report can say when the limit was reached. A block,
 * login wall or script-only page adds nothing and is not an error.
 */
async function readPublicLinkedPages(input: {
  pages: PortalSiteScanPage[];
  targets: PublicLinkTarget[];
  maxReads: number;
  onePerTarget: boolean;
  buildPage: (
    link: PublicLink,
    target: PublicLinkTarget,
    documents: ReadonlyArray<{ text: string }>,
  ) => PortalSiteScanPage | null;
}): Promise<{ pages: PortalSiteScanPage[]; unread: number }> {
  if (input.targets.length === 0) return { pages: input.pages, unread: 0 };
  const added = [...input.pages];
  const tried = new Set<string>();
  let reads = 0;
  let unread = 0;
  try {
    const { readGrantDocumentFromUrl } = await import("@/lib/ai/grant-source.server");
    for (const target of input.targets) {
      let foundInTarget = false;
      for (const link of target.links) {
        if (!link.url || !/^https:\/\//iu.test(link.url) || tried.has(link.url)) continue;
        if (input.onePerTarget && foundInTarget) continue;
        tried.add(link.url);
        if (reads >= input.maxReads) {
          unread += 1;
          continue;
        }
        reads += 1;
        try {
          const pkg = await readGrantDocumentFromUrl(link.url);
          const page = input.buildPage(link, target, pkg.documents);
          if (page) {
            added.push(page);
            foundInTarget = true;
          }
        } catch {
          // A block, login wall or missing file is not an error.
        }
      }
    }
  } catch {
    // The scan result still stands without public reads.
  }
  return { pages: added, unread };
}

/** Read public outside application forms and keep the first that shows questions. */
async function addPublicApplicationPages(
  pages: PortalSiteScanPage[],
): Promise<{ pages: PortalSiteScanPage[]; unread: number }> {
  const targets: PublicLinkTarget[] = pages
    .filter(
      (page) => !page.applicationFor && !pages.some((entry) => entry.applicationFor === page.url),
    )
    .map((page) => ({
      links: (page.applyLinks ?? [])
        .map((value) => ({ url: value.trim(), text: "" }))
        .filter((link) => Boolean(link.url)),
      parentUrl: page.url,
      grantTitle: page.heading || page.title,
    }))
    .filter((target) => target.links.length > 0);
  return readPublicLinkedPages({
    pages,
    targets,
    maxReads: MAX_PUBLIC_FORM_READS,
    onePerTarget: true,
    buildPage: (link, target, documents) =>
      buildPublicApplicationPage({
        url: link.url,
        parentUrl: target.parentUrl,
        grantTitle: target.grantTitle,
        documents,
      }),
  });
}

/** Read official rules, guidelines or checklist links as public files. */
async function addPublicDocumentPages(
  pages: PortalSiteScanPage[],
): Promise<{ pages: PortalSiteScanPage[]; unread: number }> {
  const targets: PublicLinkTarget[] = pages
    .filter((page) => !page.documentFor)
    .filter((page) => page.applicationFor || !pageLooksLikeListing(page.title ?? ""))
    .map((page) => ({
      links: (page.documentLinks ?? [])
        .map((link) => ({ url: link.url.trim(), text: link.text.trim() }))
        .filter((link) => Boolean(link.url)),
      // A guideline linked from an application page belongs to its grant page.
      parentUrl: page.applicationFor || page.url,
    }))
    .filter((target) => target.links.length > 0);
  return readPublicLinkedPages({
    pages,
    targets,
    maxReads: MAX_PUBLIC_DOCUMENT_READS,
    onePerTarget: false,
    buildPage: (link, target, documents) =>
      buildPublicDocumentPage({
        url: link.url,
        parentUrl: target.parentUrl,
        label: link.text,
        documents,
      }),
  });
}

export async function executePortalSiteScan(input: {
  ownerUserId: string;
  ownerEmail?: string | undefined;
  connectionId: string;
  scanUrl?: string | undefined;
  now?: Date | undefined;
}): Promise<PortalSiteScanReport> {
  const now = input.now ?? new Date();
  const { claimPortalLogin, recordPortalScanOutcome } =
    await import("@/lib/grants/portal-credentials.server");
  const recordOutcome = (report: PortalSiteScanReport, resume?: PortalSiteScanResume | null) =>
    recordPortalScanOutcome(input.ownerUserId, input.connectionId, {
      status: report.status,
      message: report.message || report.reason,
      saved: report.saved,
      at: now.toISOString(),
      ...(resume !== undefined ? { resume } : {}),
    }).catch(() => undefined);
  const { portalBrowserConfigured, runPortalSiteScan: runScan } =
    await import("@/lib/grants/portal-browser.server");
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

  const { scanResume: savedResume, ...loginSecret } = secret;
  const ownerEmail = (input.ownerEmail ?? "").trim() || (await readAccountEmail(input.ownerUserId));
  const firstResult = savedResume
    ? await runScan(loginSecret, savedResume)
    : await runScan(loginSecret);
  let report: PortalSiteScanReport;
  let resumeToSave: PortalSiteScanResume | null = null;
  if (firstResult.status !== "ok") {
    report = emptyReport(firstResult.status, firstResult.message, firstResult.pageUrl);
  } else {
    let scannedPages = [...firstResult.pages];
    let pagesVisited = firstResult.pagesVisited;
    let linksFound = firstResult.linksFound;
    let truncated = firstResult.truncated;
    let unreadPages = firstResult.unreadPages ?? 0;
    let droppedPages = firstResult.droppedPages ?? 0;
    let stopReason: PortalSiteScanStopReason = firstResult.stopReason ?? "";
    let pagesTextTrimmed = firstResult.pagesTextTrimmed ?? 0;
    let pagesFieldsTrimmed = firstResult.pagesFieldsTrimmed ?? 0;
    let pagesLinksTrimmed = firstResult.pagesLinksTrimmed ?? 0;
    let browserMessage = firstResult.message;
    let nextQueue = firstResult.nextQueue ?? [];
    let visitedUrls = firstResult.visitedUrls ?? [];
    let stoppedNote = "";
    let rounds = 1;
    while (
      !isPortalScanBlockedReason(stopReason) &&
      truncated &&
      nextQueue.length > 0 &&
      rounds < MAX_SITE_SCAN_ROUNDS
    ) {
      const droppedBeforeRound = droppedPages;
      const resume: PortalSiteScanResume = { queue: nextQueue, visited: visitedUrls };
      const next = await runScan(loginSecret, resume);
      rounds += 1;
      if (next.status !== "ok") {
        stoppedNote = next.message || "AutoGrant stopped before the remaining pages were read.";
        break;
      }
      scannedPages = scannedPages.concat(next.pages);
      pagesVisited += next.pagesVisited;
      linksFound += next.linksFound;
      truncated = next.truncated;
      droppedPages += next.droppedPages ?? 0;
      unreadPages = (next.unreadPages ?? 0) + droppedBeforeRound;
      stopReason = next.stopReason ?? "";
      pagesTextTrimmed += next.pagesTextTrimmed ?? 0;
      pagesFieldsTrimmed += next.pagesFieldsTrimmed ?? 0;
      pagesLinksTrimmed += next.pagesLinksTrimmed ?? 0;
      nextQueue = next.nextQueue ?? [];
      visitedUrls = next.visitedUrls ?? visitedUrls;
    }
    if (rounds > 1) {
      browserMessage =
        `Read ${pagesVisited} page${pagesVisited === 1 ? "" : "s"} from the grant site.` +
        (truncated ? " The scan reached its page or time limit." : "");
      if (isPortalScanBlockedReason(stopReason)) {
        browserMessage += ` ${PORTAL_SCAN_STOP_MESSAGES[stopReason]}`;
      }
      if (stoppedNote) browserMessage += ` ${stoppedNote}`;
    }
    if (truncated && nextQueue.length > 0 && !isPortalScanBlockedReason(stopReason)) {
      resumeToSave = { queue: nextQueue, visited: visitedUrls };
    }
    const privateTerms = [loginSecret.username, ownerEmail].filter(
      (term) => term.trim().length >= 4,
    );
    const withForms = await addPublicApplicationPages(scannedPages);
    const documentsResult = await addPublicDocumentPages(withForms.pages);
    const pages = documentsResult.pages;
    const documentLimitNote =
      documentsResult.unread > 0
        ? ` AutoGrant stopped after reading ${MAX_PUBLIC_DOCUMENT_READS} official documents, so open any unread document links yourself.`
        : "";
    const applyLimitNote =
      withForms.unread > 0
        ? ` AutoGrant stopped after reading ${MAX_PUBLIC_FORM_READS} outside application forms, so open any unread apply links yourself.`
        : "";
    const outcome = buildPortalScanSiteGrantRows({
      pages,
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
    const limitNote = truncated
      ? " This run reached its page or time limit, so some pages were not read."
      : "";
    const unreadNote =
      truncated && unreadPages > 0
        ? ` AutoGrant left ${unreadPages} page${unreadPages === 1 ? "" : "s"} unread.`
        : "";
    const droppedNote =
      droppedPages > 0
        ? ` AutoGrant also skipped ${droppedPages} page link${droppedPages === 1 ? "" : "s"} past the ${PORTAL_SCAN_QUEUE_ITEM_LIMIT.toLocaleString("en-US")}-link list cap.`
        : "";
    const trimNote =
      pagesTextTrimmed > 0
        ? ` AutoGrant cut ${pagesTextTrimmed} page${pagesTextTrimmed === 1 ? "" : "s"} at the ${PORTAL_SITE_SCAN_MAX_TEXT.toLocaleString("en-US")}-character page cap.`
        : "";
    const fieldsNote =
      pagesFieldsTrimmed > 0
        ? ` AutoGrant cut form fields on ${pagesFieldsTrimmed} page${pagesFieldsTrimmed === 1 ? "" : "s"} at the ${PORTAL_SITE_SCAN_MAX_FIELDS}-field page cap.`
        : "";
    const linksNote =
      pagesLinksTrimmed > 0
        ? ` AutoGrant cut candidate links on ${pagesLinksTrimmed} page${pagesLinksTrimmed === 1 ? "" : "s"} at the ${PORTAL_SITE_SCAN_MAX_LINKS}-link page cap.`
        : "";
    const continueNote = resumeToSave
      ? " AutoGrant saved the remaining pages and will continue from there on the next scan."
      : "";
    const reportFields = {
      pagesVisited,
      linksFound,
      truncated,
      unreadPages: truncated ? unreadPages : 0,
      droppedPages,
      stopReason: truncated ? stopReason : ("" as PortalSiteScanStopReason),
      pagesTextTrimmed,
      pagesFieldsTrimmed,
      pagesLinksTrimmed,
      unreadApplyLinks: withForms.unread,
      unreadDocumentLinks: documentsResult.unread,
      continueQueued: Boolean(resumeToSave?.queue.length),
      saved,
      admitted: outcome.admitted,
      skipped: outcome.skipped,
    };
    if (saveError) {
      report = {
        ok: false,
        reason: `The site was read, but the shared directory could not save the grants: ${saveError}`,
        status: "error",
        message: `The site was read, but the shared directory could not save the grants: ${saveError}`,
        ...reportFields,
        saved: 0,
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
        message: `${browserMessage}${savedNote}${limitNote}${unreadNote}${droppedNote}${trimNote}${fieldsNote}${linksNote}${continueNote}${applyLimitNote}${documentLimitNote}`,
        ...reportFields,
      };
    }
  }

  await recordOutcome(report, report.status === "ok" ? resumeToSave : undefined);
  return report;
}
