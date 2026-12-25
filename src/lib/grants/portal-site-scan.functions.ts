/**
 * Owner-only portal site scan.
 *
 * One saved login opens a grant website in the remote browser. AutoGrant reads
 * the grant pages on that same site, keeps only the rows that pass the shared
 * feed rules, and upserts them into `site_grants` for every signed-in user.
 * A non-owner is refused before any login is claimed or browser starts.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { verifiedOwner } from "@/lib/auth/owner.server";
import type { PortalLoginSummary } from "@/lib/grants/portal-browser";
import type { PortalSiteScanReport } from "@/lib/grants/portal-site-scan";
import type { BlockedGrantPage, GrantResearchItem } from "@/lib/grants/grant-page-review";

type LooseContext = { claims?: { email?: unknown } | undefined; userId: string };

function ownerRefusal(message: string): PortalSiteScanReport {
  return {
    ok: false,
    reason: message,
    status: "error",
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
  };
}

export const runPortalSiteScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        connectionId: z.string().uuid(),
        scanUrl: z.string().trim().max(2048).optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }): Promise<PortalSiteScanReport> => {
    const owner = await verifiedOwner(context as unknown as LooseContext);
    if (!owner.ok) return ownerRefusal(owner.reason);
    const { executePortalSiteScan } = await import("@/lib/grants/portal-site-scan.server");
    return executePortalSiteScan({
      ownerUserId: owner.userId,
      ownerEmail: String((context as unknown as LooseContext).claims?.email ?? ""),
      connectionId: data.connectionId,
      ...(data.scanUrl !== undefined ? { scanUrl: data.scanUrl } : {}),
    });
  });

/** Turn weekly or monthly automatic scans on or off for one saved login. */
export const setPortalScanSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        connectionId: z.string().uuid(),
        cadence: z.enum(["off", "weekly", "monthly"]),
        scanUrl: z.string().trim().max(2048).optional(),
      })
      .parse(input ?? {}),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: boolean; reason: string; connection?: PortalLoginSummary }> => {
      const owner = await verifiedOwner(context as unknown as LooseContext);
      if (!owner.ok) return { ok: false, reason: owner.reason };
      try {
        const { setPortalScanCadence } = await import("@/lib/grants/portal-credentials.server");
        const connection = await setPortalScanCadence(
          owner.userId,
          data.connectionId,
          data.cadence,
          data.scanUrl !== undefined ? { scanUrl: data.scanUrl } : undefined,
        );
        return { ok: true, reason: "", connection };
      } catch (error) {
        return {
          ok: false,
          reason:
            error instanceof Error
              ? error.message
              : "AutoGrant could not save that scan schedule. Try again.",
        };
      }
    },
  );

export type GrantPageReviewResult = {
  ok: boolean;
  reason: string;
  blocked: BlockedGrantPage[];
  doneIds: string[];
  research: GrantResearchItem[];
};

/** Owner-only list of blocked grant pages, saved done marks and research rows. */
export const loadGrantPageReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({}).parse(input ?? {}))
  .handler(async ({ context }): Promise<GrantPageReviewResult> => {
    const owner = await verifiedOwner(context as unknown as LooseContext);
    if (!owner.ok) {
      return { ok: false, reason: owner.reason, blocked: [], doneIds: [], research: [] };
    }
    try {
      const { loadGrantPageReview: read } = await import("@/lib/grants/grant-page-review.server");
      const state = await read(owner.userId);
      return { ok: true, reason: "", ...state };
    } catch (error) {
      return {
        ok: false,
        reason:
          error instanceof Error
            ? error.message
            : "AutoGrant could not read the blocked-page list.",
        blocked: [],
        doneIds: [],
        research: [],
      };
    }
  });

/** Mark one blocked page done so the next page moves into the three-item queue. */
export const markBlockedGrantPageDone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().trim().min(1).max(160) }).parse(input ?? {}))
  .handler(
    async ({ data, context }): Promise<{ ok: boolean; reason: string; doneIds: string[] }> => {
      const owner = await verifiedOwner(context as unknown as LooseContext);
      if (!owner.ok) return { ok: false, reason: owner.reason, doneIds: [] };
      try {
        const { markBlockedGrantPageDone: mark } =
          await import("@/lib/grants/grant-page-review.server");
        const doneIds = await mark(owner.userId, data.id);
        return { ok: true, reason: "", doneIds };
      } catch (error) {
        return {
          ok: false,
          reason:
            error instanceof Error
              ? error.message
              : "AutoGrant could not save that done mark. Try again.",
          doneIds: [],
        };
      }
    },
  );
