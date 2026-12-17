import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { verifiedOwner } from "@/lib/auth/owner.server";
import {
  planSiteAuditRun,
  siteAuditDiff,
  siteAuditNextRunAt,
  type FixedSiteAuditIssue,
  type SiteAuditIssue,
  type SiteAuditReport,
  type SiteAuditRunSummary,
  type StoredSiteAudit,
} from "./site-audit";

/**
 * The owner's automatic SEO site audit.
 *
 * It runs by itself at most once a week when the owner opens the analytics
 * page. A run is split into chunks so it fits a Cloudflare Worker request; the
 * page calls again while `inProgress` is true. A failed run waits a day. A
 * manual run waits an hour. No AI or SEO credits are used. A founder is refused
 * before any stored report is read.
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
    const now = Date.now();
    let state: StoredSiteAudit;
    try {
      state = await server.readStoredSiteAudit(owner.userId);
    } catch {
      return refused("The site audit could not be read.");
    }

    // A saved checkpoint means an audit was interrupted. Finish it first,
    // whatever the weekly schedule says.
    if (!state.checkpoint) {
      const plan = planSiteAuditRun({
        report: state.report,
        attemptedAt: state.attemptedAt,
        force: data.force === true,
        now,
      });
      if (plan.action === "return_fresh") {
        return view(state, {
          ran: false,
          reason: "",
          inProgress: false,
          pagesChecked: state.report?.pagesCrawled ?? 0,
          pagesTotal: state.report?.pagesCrawled ?? 0,
        });
      }
      if (plan.action === "wait") {
        return view(state, {
          ran: false,
          reason: plan.reason,
          inProgress: false,
          pagesChecked: 0,
          pagesTotal: 0,
        });
      }
      try {
        state = await server.markSiteAuditAttempt(owner.userId, new Date(now).toISOString());
      } catch {
        // A failed marker is not worth losing the run over.
      }
    }

    try {
      const result = await server.runSiteAuditChunkNow(state.checkpoint ?? null, new Date());
      if (result.report) {
        state = await server.saveSiteAuditReport(owner.userId, result.report);
        return view(state, {
          ran: true,
          reason: "",
          inProgress: false,
          pagesChecked: result.report.pagesCrawled,
          pagesTotal: result.report.pagesCrawled,
        });
      }
      if (result.checkpoint) {
        state = await server.saveSiteAuditCheckpoint(owner.userId, result.checkpoint);
        return view(state, {
          ran: true,
          reason: "",
          inProgress: true,
          pagesChecked: result.checkpoint.fetchedCount,
          pagesTotal: Object.keys(result.checkpoint.known).length,
        });
      }
      throw new Error("The site audit did not return a result.");
    } catch (error) {
      try {
        state = await server.markSiteAuditFailure(owner.userId, new Date().toISOString());
      } catch {
        // Keep the old report if the retry marker cannot be saved.
      }
      return {
        ...view(state, {
          ran: false,
          reason:
            error instanceof Error && error.message
              ? error.message
              : "The site audit could not run. Try again later.",
          inProgress: false,
          pagesChecked: 0,
          pagesTotal: 0,
        }),
        ok: false,
      };
    }
  });
