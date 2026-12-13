import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * The owner's learning decisions.
 *
 * A rule changes the writer prompt only after the owner saves "yes" here. A
 * non-owner is refused before any decision is read or written.
 */

type LooseContext = {
  claims?: { email?: unknown } | undefined;
  userId: string;
};

async function verifiedOwner(
  context: LooseContext,
): Promise<{ ok: true; userId: string } | { ok: false; reason: string }> {
  const { isOwnerEmail } = await import("./learning.server");
  let email = String(context.claims?.email ?? "")
    .trim()
    .toLowerCase();
  if (!email) {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      email = String(data?.user?.email ?? "")
        .trim()
        .toLowerCase();
    } catch {
      // Fall through to the refusal.
    }
  }
  return isOwnerEmail(email)
    ? { ok: true, userId: context.userId }
    : { ok: false, reason: "Only the owner can change a writing rule." };
}

/** The rules the owner has approved. Nothing else is returned. */
export const loadLearning = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const owner = await verifiedOwner(context as unknown as LooseContext);
    if (!owner.ok) return { ok: false as const, approvedIds: [] as string[], reason: owner.reason };
    const { ownerRuleIds } = await import("./learning.server");
    return { ok: true as const, approvedIds: await ownerRuleIds(), reason: "" };
  });

const decisionInput = z.object({
  ruleId: z.string().trim().min(1).max(80),
  approved: z.boolean(),
});

/**
 * Save one decision. The owner says yes, the rule is added; the owner says no,
 * it is removed. A failed write returns the reason instead of pretending.
 */
export const setLearningRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => decisionInput.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const owner = await verifiedOwner(context as unknown as LooseContext);
    if (!owner.ok) {
      return { ok: false as const, approvedIds: [] as string[], reason: owner.reason };
    }
    const { ownerRuleIds, saveOwnerRuleIds } = await import("./learning.server");
    const current = new Set(await ownerRuleIds());
    if (data.approved) current.add(data.ruleId);
    else current.delete(data.ruleId);
    try {
      const approvedIds = await saveOwnerRuleIds(owner.userId, [...current]);
      return { ok: true as const, approvedIds, reason: "" };
    } catch (error) {
      return {
        ok: false as const,
        approvedIds: [...current],
        reason: error instanceof Error ? error.message : "The decision could not be saved.",
      };
    }
  });
