import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { deleteAccountForUser } from "./account-delete.server";

const deleteAccountInput = z.object({
  confirmation: z.string().max(40),
});

/**
 * Permanently deletes the signed-in applicant's account. The typed
 * confirmation is checked again on the server so a stray client call cannot
 * trigger an irreversible delete.
 */
export const deleteAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => deleteAccountInput.parse(input))
  .handler(async ({ data, context }) => {
    if (data.confirmation.trim() !== "DELETE") {
      throw new Error("Type DELETE to confirm account deletion.");
    }
    if (!process.env["SUPABASE_URL"] || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
      throw new Error(
        "Account deletion is not configured on this deployment. Contact support to remove your account.",
      );
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await deleteAccountForUser(supabaseAdmin, context.userId);
    return { deleted: true as const };
  });
