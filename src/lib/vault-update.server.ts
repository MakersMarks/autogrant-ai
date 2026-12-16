import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  isGeneratedVaultSlotKey,
  resolveVaultCategory,
  resolveVaultSlotKey,
  type VaultCategoryTag,
} from "./grants";

export type VaultMetadataUpdate = {
  documentId: string;
  fileName?: string | undefined;
  slotKey?: string | undefined;
  categoryTag?: string | null | undefined;
};

export type VaultMetadataUpdateResult = {
  id: string;
  name: string;
  slotKey: string;
  categoryTag?: VaultCategoryTag;
};

/**
 * Rename a Vault file or change its type and category. AutoGrant-created files
 * keep their slot key so readiness and drafting checks keep working. A type
 * change keeps the unique type slot by adding the same short suffix used on
 * upload when another file already holds that type.
 */
export async function updateVaultMetadataForUser(
  supabase: SupabaseClient<Database>,
  userId: string,
  input: VaultMetadataUpdate,
): Promise<VaultMetadataUpdateResult> {
  const { data: row, error } = await supabase
    .from("vault_documents")
    .select("id, file_name, storage_path, mime_type, slot_key, category_tag")
    .eq("id", input.documentId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the Vault file before updating it: ${error.message}`);
  if (!row) throw new Error("That Vault file is not available in your private Vault.");
  if (!row.storage_path.startsWith(`${userId}/`))
    throw new Error("Vault ownership verification failed.");

  let nextName = row.file_name;
  if (input.fileName !== undefined) {
    const cleaned = input.fileName.trim();
    if (!cleaned) throw new Error("Enter a file name before saving.");
    if (cleaned.length > 255) throw new Error("File names must be 255 characters or fewer.");
    if (
      cleaned.includes("/") ||
      cleaned.includes("\\") ||
      Array.from(cleaned).some((char) => char.charCodeAt(0) < 32)
    )
      throw new Error("File names cannot include slashes or control characters.");
    nextName = cleaned;
  }

  let nextSlot = row.slot_key;
  if (input.slotKey !== undefined) {
    if (isGeneratedVaultSlotKey(row.slot_key) || !row.slot_key) {
      throw new Error(
        "AutoGrant-created files keep their file type. You can change the name or category instead.",
      );
    }
    const requested = input.slotKey.trim();
    if (!requested || !/^[a-z0-9_]+$/u.test(requested))
      throw new Error("Choose a valid Vault file type.");
    const base = requested === "other" ? `chat-upload-${row.id}` : requested;
    const { data: conflict, error: conflictError } = await supabase
      .from("vault_documents")
      .select("id")
      .eq("user_id", userId)
      .eq("slot_key", base)
      .neq("id", row.id)
      .maybeSingle();
    if (conflictError)
      throw new Error(`Could not check the Vault file type: ${conflictError.message}`);
    nextSlot = conflict ? `${base}--${row.id.slice(0, 8)}` : base;
  }

  const requestedCategory = input.categoryTag === undefined ? row.category_tag : input.categoryTag;
  const effectiveCategory = resolveVaultCategory(nextSlot, requestedCategory);

  const { data: updated, error: updateError } = await supabase
    .from("vault_documents")
    .update({
      file_name: nextName,
      slot_key: nextSlot,
      category_tag: effectiveCategory,
    })
    .eq("id", row.id)
    .eq("user_id", userId)
    .select("id, file_name, slot_key, category_tag")
    .maybeSingle();
  if (updateError) throw new Error(`Could not update the Vault file: ${updateError.message}`);
  if (!updated) throw new Error("That Vault file could not be found, so no changes were saved.");

  const categoryTag = resolveVaultCategory(updated.slot_key, updated.category_tag);
  return {
    id: updated.id,
    name: updated.file_name,
    slotKey: resolveVaultSlotKey(updated.slot_key, updated.file_name),
    ...(categoryTag ? { categoryTag } : {}),
  };
}
