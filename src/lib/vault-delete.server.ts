import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { evaluateAutopilotGate } from "@/lib/grants-gov/scoring";

/** Storage cleanup must never hold the delete request open indefinitely. */
export const VAULT_CLEANUP_TIMEOUT_MS = 8000;

export interface VaultDeleteOutcome {
  message: string;
  cleanupWarning?: string;
  autopilotLocked?: boolean;
  autopilotMissing?: string[];
  autopilotWarning?: string;
}

/**
 * Deletes one Vault record owned by the signed-in user, locks Autopilot if the
 * remaining Vault no longer meets its requirements, then best-effort removes
 * the stored object.
 *
 * The database row is the source of truth, so it is removed first. A storage
 * failure leaves an unreachable orphan object rather than a Vault entry the
 * user cannot delete. Treating an already-missing row as success also makes
 * simultaneous deletes from the UI and Stark safe.
 */
export async function deleteVaultForUser(
  supabase: SupabaseClient<Database>,
  userId: string,
  documentId: string,
): Promise<VaultDeleteOutcome> {
  const owned = await supabase
    .from("vault_documents")
    .select("id, storage_path")
    .eq("id", documentId)
    .eq("user_id", userId)
    .maybeSingle();

  if (owned.error) throw new Error(`Could not verify the Vault record: ${owned.error.message}`);
  if (!owned.data) {
    return { message: "That Vault file was already deleted." };
  }

  const storagePath = owned.data.storage_path;
  if (storagePath && !storagePath.startsWith(`${userId}/`)) {
    throw new Error(
      "This document is outside your private Vault and cannot be deleted from this account.",
    );
  }

  const deletion = await supabase
    .from("vault_documents")
    .delete()
    .eq("id", documentId)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();

  if (deletion.error) {
    throw new Error(`Could not delete the Vault record: ${deletion.error.message}`);
  }

  if (!deletion.data) {
    // A second request may have removed the row between our read and delete.
    // Re-read before calling that success: an RLS policy can also turn a delete
    // into a silent no-op, and reporting that as deleted would be false.
    const remainingRecord = await supabase
      .from("vault_documents")
      .select("id")
      .eq("id", documentId)
      .eq("user_id", userId)
      .maybeSingle();
    if (remainingRecord.error) {
      throw new Error(`Could not confirm the Vault deletion: ${remainingRecord.error.message}`);
    }
    if (remainingRecord.data) {
      throw new Error(
        "The Vault record could not be deleted. No row was removed; check your account permissions.",
      );
    }
  }

  // The row is already gone. Nothing after this point may turn a successful
  // deletion into a reported failure: a profile lock or storage cleanup issue
  // is a warning, and both run concurrently to keep the request short.
  const [autopilot, cleanupWarning] = await Promise.all([
    lockAutopilotIfNeeded(supabase, userId).catch(
      (cause: unknown): { locked: boolean; missing?: string[]; warning?: string } => ({
        locked: false,
        warning: `Autopilot could not be checked: ${
          cause instanceof Error ? cause.message : "unknown error"
        }`,
      }),
    ),
    storagePath ? removeStoredObject(supabase, storagePath) : Promise.resolve(undefined),
  ]);

  return {
    message: "Deleted the Vault file.",
    ...(cleanupWarning ? { cleanupWarning } : {}),
    ...(autopilot.locked ? { autopilotLocked: true, autopilotMissing: autopilot.missing } : {}),
    ...(autopilot.warning ? { autopilotWarning: autopilot.warning } : {}),
  };
}

async function lockAutopilotIfNeeded(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<{ locked: boolean; missing?: string[]; warning?: string }> {
  const profile = await supabase
    .from("profiles")
    .select("project_name, autopilot")
    .eq("id", userId)
    .maybeSingle();

  if (profile.error) {
    return { locked: false, warning: `Autopilot could not be checked: ${profile.error.message}` };
  }
  if (!profile.data?.autopilot) return { locked: false };

  const remaining = await supabase.from("vault_documents").select("slot_key").eq("user_id", userId);

  if (remaining.error) {
    return {
      locked: false,
      warning: `Autopilot could not be checked against the remaining Vault: ${remaining.error.message}`,
    };
  }

  const gate = evaluateAutopilotGate({
    projectName: profile.data.project_name ?? "",
    evidence: (remaining.data ?? []).map((row) => ({ slotKey: row.slot_key ?? "" })),
  });
  if (gate.allowed) return { locked: false };

  const update = await supabase
    .from("profiles")
    .update({ autopilot: false })
    .eq("id", userId)
    .select("id")
    .maybeSingle();

  if (update.error) {
    return {
      locked: false,
      warning: `Autopilot could not be locked after deletion: ${update.error.message}`,
    };
  }
  if (!update.data) {
    return {
      locked: false,
      warning: "Autopilot was not locked because the profile could not be updated.",
    };
  }

  return { locked: true, missing: gate.missing };
}

async function removeStoredObject(
  supabase: SupabaseClient<Database>,
  storagePath: string,
): Promise<string | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const removal = supabase.storage.from("vault").remove([storagePath]);
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("the storage cleanup timed out")),
        VAULT_CLEANUP_TIMEOUT_MS,
      );
    });
    const result = await Promise.race([removal, timeout]);
    if (result.error) {
      return `The stored copy could not be cleaned up: ${result.error.message}`;
    }
    return undefined;
  } catch (cause) {
    return `The stored copy could not be cleaned up: ${
      cause instanceof Error ? cause.message : "unknown storage error"
    }`;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
