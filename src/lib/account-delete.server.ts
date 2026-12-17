import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/**
 * `profiles` cascades from `auth.users`, and `draft_jobs`/`draft_sections`
 * cascade from `profiles`. But `applications` and `vault_documents` have no
 * foreign key, so deleting the auth user alone would leave the applicant's
 * tracker and Vault rows behind. Vault objects also live in storage, outside
 * the database. `analytics_events` is server-only and has no foreign key, so
 * its `user_id` link is cleared explicitly and the events stay as anonymous
 * counts. Account deletion therefore removes the Vault objects, the tracker,
 * Vault records and analytics link, then the profile and sign-in account last.
 */
export type AccountDeleteClient = SupabaseClient<Database>;

const VAULT_BUCKET = "vault";
const PAGE_SIZE = 1000;
const MAX_FOLDER_DEPTH = 8;
const REMOVE_BATCH_SIZE = 100;

async function listVaultObjects(
  admin: AccountDeleteClient,
  prefix: string,
  depth = 0,
): Promise<string[]> {
  if (depth > MAX_FOLDER_DEPTH) {
    throw new Error(
      "The Vault folder structure is deeper than expected, so the account was not deleted.",
    );
  }

  const paths: string[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await admin.storage
      .from(VAULT_BUCKET)
      .list(prefix, { limit: PAGE_SIZE, offset });
    if (error) {
      throw new Error(`Could not list this account's Vault files: ${error.message}`);
    }
    const entries = data ?? [];
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`;
      if (entry.id === null) {
        paths.push(...(await listVaultObjects(admin, path, depth + 1)));
      } else {
        paths.push(path);
      }
    }
    if (entries.length < PAGE_SIZE) break;
  }
  return paths;
}

/** Permanently deletes one account's data, files, and sign-in record. */
export async function deleteAccountForUser(
  admin: AccountDeleteClient,
  userId: string,
): Promise<void> {
  const { data: documents, error: documentsError } = await admin
    .from("vault_documents")
    .select("storage_path")
    .eq("user_id", userId);
  if (documentsError) {
    throw new Error(`Could not read this account's Vault records: ${documentsError.message}`);
  }

  const storedPaths = new Set(
    (documents ?? []).map((document) => document.storage_path).filter(Boolean),
  );
  for (const path of await listVaultObjects(admin, userId)) storedPaths.add(path);

  const paths = [...storedPaths];
  for (let index = 0; index < paths.length; index += REMOVE_BATCH_SIZE) {
    const batch = paths.slice(index, index + REMOVE_BATCH_SIZE);
    const { error } = await admin.storage.from(VAULT_BUCKET).remove(batch);
    if (error) {
      throw new Error(`Could not remove this account's Vault files: ${error.message}`);
    }
  }

  const { error: applicationsError } = await admin
    .from("applications")
    .delete()
    .eq("user_id", userId);
  if (applicationsError) {
    throw new Error(`Could not remove the application tracker: ${applicationsError.message}`);
  }

  const { error: vaultError } = await admin.from("vault_documents").delete().eq("user_id", userId);
  if (vaultError) {
    throw new Error(`Could not remove the Vault records: ${vaultError.message}`);
  }

  const { error: analyticsError } = await admin
    .from("analytics_events")
    .update({ user_id: null })
    .eq("user_id", userId);
  if (analyticsError) {
    throw new Error(
      `Could not remove the account link from usage events: ${analyticsError.message}`,
    );
  }

  const { error: profileError } = await admin.from("profiles").delete().eq("id", userId);
  if (profileError) {
    throw new Error(`Could not remove the business profile: ${profileError.message}`);
  }

  const { error: authError } = await admin.auth.admin.deleteUser(userId);
  if (authError) {
    throw new Error(
      `Your data was removed, but the sign-in account could not be deleted: ${authError.message}. Try again.`,
    );
  }
}
