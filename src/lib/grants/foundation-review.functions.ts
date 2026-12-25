import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { verifiedOwner } from "@/lib/auth/owner.server";
import {
  buildSiteGrantRow,
  pendingCandidates,
  readCandidates,
  type FoundationCandidate,
  type FoundationDecision,
} from "@/lib/grants/foundation-candidates";
import raw from "@/data/foundation-candidates.json";
import { removedGrantIds } from "@/lib/grants/merge-sources";

/**
 * The owner's review of IRS 990 candidates.
 *
 * The list comes from the checked file the scrub wrote. A non-owner is refused
 * before any read. "Add" writes one row to `site_grants` and records the
 * decision on the owner's account. "Skip" records the decision and writes
 * nothing. No candidate is added without a click.
 */

type LooseContext = { claims?: { email?: unknown } | undefined; userId: string };
type Admin = {
  from: (table: string) => {
    upsert: (
      row: Record<string, unknown>,
      options: { onConflict: string },
    ) => Promise<{ error?: { message?: string } | null }>;
  };
};
const META_KEY = "autogrant_foundation_decisions";
const MAX_DECISIONS = 200;

async function client() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Admin & {
    auth: {
      admin: {
        getUserById: (id: string) => Promise<{
          data?: { user?: { user_metadata?: Record<string, unknown> | null } | null } | null;
        }>;
        updateUserById: (
          id: string,
          input: { user_metadata: Record<string, unknown> },
        ) => Promise<{ error?: unknown }>;
      };
    };
  };
}

function readDecisions(metadata: Record<string, unknown> | null | undefined) {
  const stored = metadata?.[META_KEY];
  const out: Record<string, FoundationDecision> = {};
  if (!stored || typeof stored !== "object") return out;
  for (const [id, value] of Object.entries(stored as Record<string, unknown>)) {
    if (value === "approved" || value === "skipped") out[id] = value;
  }
  return out;
}

async function loadOwner(userId: string) {
  const db = await client();
  const { data } = await db.auth.admin.getUserById(userId);
  const metadata = data?.user?.user_metadata ?? {};
  return { db, metadata, decisions: readDecisions(metadata) };
}

export type FoundationReview = {
  ok: boolean;
  reason: string;
  rows: FoundationCandidate[];
  decided: number;
};

export const loadFoundationCandidates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<FoundationReview> => {
    const owner = await verifiedOwner(context as unknown as LooseContext);
    if (!owner.ok) return { ok: false, reason: owner.reason, rows: [], decided: 0 };
    const candidates = readCandidates(raw).filter(
      (candidate) => !removedGrantIds.has(candidate.id),
    );
    try {
      const { decisions } = await loadOwner(owner.userId);
      const rows = pendingCandidates(candidates, decisions);
      return {
        ok: true,
        reason: "",
        rows,
        decided: candidates.length - rows.length,
      };
    } catch {
      return {
        ok: true,
        reason: "The saved decisions could not be read. Showing every candidate.",
        rows: candidates,
        decided: 0,
      };
    }
  });

const decisionInput = z.object({
  id: z.string().trim().min(1).max(90),
  decision: z.enum(["approve", "skip"]),
});

export const decideFoundationCandidate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => decisionInput.parse(value ?? {}))
  .handler(async ({ data, context }) => {
    const owner = await verifiedOwner(context as unknown as LooseContext);
    if (!owner.ok) return { ok: false, reason: owner.reason };
    const candidate = readCandidates(raw).find((row) => row.id === data.id);
    if (!candidate) return { ok: false, reason: "That candidate is no longer in the review list." };
    if (removedGrantIds.has(candidate.id)) {
      return {
        ok: false,
        reason: "That grant was removed from the directory on purpose and cannot be added back.",
      };
    }

    const { db, metadata, decisions } = await loadOwner(owner.userId);
    if (data.decision === "approve") {
      const row = buildSiteGrantRow(candidate);
      if (!row) return { ok: false, reason: "The candidate is missing a verified amount or link." };
      const { error } = await db.from("site_grants").upsert(row, { onConflict: "id" });
      if (error) {
        return { ok: false, reason: error.message || "The directory row could not be saved." };
      }
    }

    // Keep the newest decisions only, so the session token stays small.
    const next: Record<string, FoundationDecision> = {
      ...decisions,
      [candidate.id]: data.decision === "approve" ? "approved" : "skipped",
    };
    const trimmed = Object.fromEntries(Object.entries(next).slice(-MAX_DECISIONS));
    const { error: saveError } = await db.auth.admin.updateUserById(owner.userId, {
      user_metadata: { ...metadata, [META_KEY]: trimmed },
    });
    if (saveError) {
      return {
        ok: false,
        reason:
          data.decision === "approve"
            ? "The grant was added, but the decision could not be saved. It may show again."
            : "The skip could not be saved.",
      };
    }
    return { ok: true, reason: "" };
  });
