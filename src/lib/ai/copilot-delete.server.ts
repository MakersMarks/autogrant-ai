import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { deleteVaultForUser } from "@/lib/vault-delete.server";
import { vaultDeleteNotes } from "@/lib/vault-delete-message";

/** The Stark-facing delete result, using the same outcome notes as the Vault UI. */
export async function performCopilotVaultDelete(
  supabase: SupabaseClient<Database>,
  userId: string,
  documentId: string,
): Promise<{ message: string }> {
  const outcome = await deleteVaultForUser(supabase, userId, documentId);
  const notes = vaultDeleteNotes(outcome);
  return { message: notes ? `${outcome.message} ${notes}` : outcome.message };
}
