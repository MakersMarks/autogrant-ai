import { supabase } from "../integrations/supabase/client";
import { validateVaultFile as validateVaultFileRule } from "./grants";

export interface VaultDocument {
  id: string;
  name: string;
  size: number;
  type: string;
  uploadedAt: string;
  storagePath?: string;
  publicUrl?: string;
  categoryTag?: "legal_tax" | "license_permit" | "vendor_quote" | "financial";
  grantId?: string;
  metadataWarning?: string;
  slotKey?: string;
}

export function vaultCategoryMetadata(value: unknown): Pick<VaultDocument, "categoryTag"> {
  return value === "legal_tax" ||
    value === "license_permit" ||
    value === "vendor_quote" ||
    value === "financial"
    ? { categoryTag: value }
    : {};
}

export function validateVaultFile(file: File): { valid: boolean; error?: string } {
  const error = validateVaultFileRule(file);
  return error ? { valid: false, error } : { valid: true };
}

export type VaultTextUpdateResult = {
  size: number;
  storagePath: string;
  cleanupWarning?: string;
};

export async function updateVaultTextDocument(
  doc: VaultDocument,
  content: string,
): Promise<VaultTextUpdateResult> {
  if (!doc.type.startsWith("text/") || !doc.storagePath) {
    throw new Error("Only stored text documents can be edited in the Vault.");
  }
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError) throw new Error(`Could not verify the current user: ${authError.message}`);
  if (!user) throw new Error("Please sign in before editing Vault documents.");
  if (!doc.storagePath.startsWith(`${user.id}/`)) {
    throw new Error(
      "This document is outside your private Vault and cannot be edited from this account.",
    );
  }

  const blob = new Blob([content], { type: doc.type });
  const safeName = doc.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "document.txt";
  const storagePath = `${user.id}/${crypto.randomUUID()}-${safeName}`;
  const upload = await supabase.storage.from("vault").upload(storagePath, blob, {
    contentType: doc.type,
  });
  if (upload.error)
    throw new Error(`Could not upload the edited document: ${upload.error.message}`);

  const update = await supabase
    .from("vault_documents")
    .update({ storage_path: storagePath, size_bytes: blob.size })
    .eq("id", doc.id)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();
  if (update.error || !update.data) {
    const cleanup = await supabase.storage.from("vault").remove([storagePath]);
    if (cleanup.error) {
      throw new Error(
        `Document metadata update failed (${update.error?.message ?? "record not found or not owned by this user"}) and the new file could not be removed (${cleanup.error.message}). The original document remains unchanged.`,
      );
    }
    throw new Error(
      `Document metadata update failed: ${update.error?.message ?? "record not found or not owned by this user"}`,
    );
  }

  const cleanup = await supabase.storage.from("vault").remove([doc.storagePath]);
  if (cleanup.error) {
    return {
      size: blob.size,
      storagePath,
      cleanupWarning: `The edited document was saved, but the previous stored file could not be removed: ${cleanup.error.message}`,
    };
  }
  return { size: blob.size, storagePath };
}
