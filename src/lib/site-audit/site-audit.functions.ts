import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { verifiedOwner } from "@/lib/auth/owner.server";
import {
  siteAuditDiff,
  siteAuditNextRunAt,
  type FixedSiteAuditIssue,
  type SiteAuditIssue,
  type SiteAuditReport,
  type SiteAuditRunSummary,
  type StoredSiteAudit,
} from "./site-audit";

/**
 * The owner's SEO site audit.
 *
 * A Cloudflare cron trigger runs the weekly audit in the background, one page
 * every 10 minutes. Opening this page shows the latest report, continues a
 * saved checkpoint, and offers a manual run with a one-hour cooldown. The
 * panel writes to the same owner account as the background job. No AI or SEO
 * credits are used. A founder is refused before any stored report is read.
 */

export type SiteAuditLoadResult = {
  ok: boolean;
  reason: string;
  report: SiteAuditReport | null;
  previousAt: string | null;
  firstRun: boolean;
  newIssues: SiteAuditIssue[];
  fixedIssues: FixedSiteAuditIssue[];
  runs: SiteAuditRunSummary[];
  ran: boolean;
  inProgress: boolean;
  pagesChecked: number;
  pagesTotal: number;
  nextRunAt: string | null;
};

type LooseContext = { claims?: { email?: unknown } | undefined; userId: string };

const input = z.object({ force: z.boolean().optional() });

function refused(reason: string): SiteAuditLoadResult {
  return {
    ok: false,
    reason,
    report: null,
    previousAt: null,
    firstRun: false,
    newIssues: [],
    fixedIssues: [],
    runs: [],
    ran: false,
    inProgress: false,
    pagesChecked: 0,
    pagesTotal: 0,
    nextRunAt: null,
  };
}

function view(
  state: StoredSiteAudit,
  input: {
    ran: boolean;
    reason: string;
    inProgress: boolean;
    pagesChecked: number;
    pagesTotal: number;
  },
): SiteAuditLoadResult {
  const diff = siteAuditDiff(state.report, state.previousKeys, state.previousAt);
  return {
    ok: true,
    reason: input.reason,
    report: state.report,
    previousAt: state.previousAt,
    firstRun: diff.firstRun,
    newIssues: diff.newIssues,
    fixedIssues: diff.fixedIssues,
    runs: state.runs,
    ran: input.ran,
    inProgress: input.inProgress,
    pagesChecked: input.pagesChecked,
    pagesTotal: input.pagesTotal,
    nextRunAt: siteAuditNextRunAt(state),
  };
}

export const loadSiteAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => input.parse(value ?? {}))
  .handler(async ({ data, context }): Promise<SiteAuditLoadResult> => {
    const owner = await verifiedOwner(context as unknown as LooseContext);
    if (!owner.ok) return refused(owner.reason);

    const server = await import("./site-audit.server");
    // Every owner sees and controls the same audit account as the cron job.
    let targetUserId = owner.userId;
    try {
      targetUserId = (await server.findSiteAuditOwnerUserId()) ?? owner.userId;
    } catch {
      // Fall back to the signed-in owner when the account list is unavailable.
    }
    const step = await server.runOwnerSiteAuditStep(targetUserId, {
      force: data.force === true,
    });
    const result = view(step.state, {
      ran: step.ran,
      reason: step.reason,
      inProgress: step.inProgress,
      pagesChecked: step.pagesChecked,
      pagesTotal: step.pagesTotal,
    });
    return step.failed ? { ...result, ok: false } : result;
  });
