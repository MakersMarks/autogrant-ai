import { isOwnerEmail } from "@/lib/analytics/learning.server";

/**
 * The owner check for an owner-only server action.
 *
 * The email comes from the verified bearer claims. When the claims carry no
 * email, the account is read once on the server. A non-owner is refused before
 * any decision is read or written.
 */

type LooseContext = {
  claims?: { email?: unknown } | undefined;
  userId: string;
};

export async function verifiedOwner(
  context: LooseContext,
): Promise<{ ok: true; userId: string } | { ok: false; reason: string }> {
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
    : { ok: false, reason: "Only the owner can open this report." };
}
