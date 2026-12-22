import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  assertRequirementsForGrant,
  carrySavedSummary,
  grantRequirementBOMSchema,
  requirementChecklistFileName,
  type GrantRequirementBOM,
} from "@/lib/ai/rfp-parser";
import { isProfileOrChoiceField } from "@/lib/grants/application-form";

/**
 * The saved guidelines checklist lives in the private Vault under a slot keyed
 * by a hash of the grant id. The studio and the public-preview merge read the
 * same slot, so a founder-pasted portal question is visible everywhere the
 * playbook is shown.
 */
export async function grantRequirementsSlotKey(grantId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(grantId));
  const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
  return `grant-requirements-${key}`;
}

export async function loadSavedRequirements(
  supabase: Pick<SupabaseClient<Database>, "from" | "storage">,
  userId: string,
  grantId: string,
): Promise<GrantRequirementBOM | null> {
  if (!grantId.trim()) return null;
  const slotKey = await grantRequirementsSlotKey(grantId);
  const { data: saved, error } = await supabase
    .from("vault_documents")
    .select("storage_path")
    .eq("user_id", userId)
    .eq("slot_key", slotKey)
    .maybeSingle();
  if (error || !saved) return null;
  const { data: file, error: downloadError } = await supabase.storage
    .from("vault")
    .download(saved.storage_path);
  if (downloadError || !file) return null;
  let parsedBom: GrantRequirementBOM;
  try {
    const parsed = grantRequirementBOMSchema.safeParse(JSON.parse(await file.text()));
    if (!parsed.success) return null;
    parsedBom = parsed.data;
  } catch {
    return null;
  }
  if (parsedBom.grantId !== grantId) {
    throw new Error("The saved checklist belongs to a different grant. Nothing was read or drafted.");
  }
  // Older saved reads may still carry profile or choice labels from a form.
  // Hide them at load time as well as during a fresh read.
  return {
    ...parsedBom,
    ...(parsedBom.extractedPrompts
      ? {
          extractedPrompts: parsedBom.extractedPrompts.filter(
            (prompt) => !isProfileOrChoiceField(prompt.question),
          ),
        }
      : {}),
  };
}

/** Save one grant's requirements checklist in the private Vault. */
export async function saveGrantRequirementsToVault(
  supabase: Pick<SupabaseClient<Database>, "from" | "storage">,
  userId: string,
  expectedGrantId: string,
  requirements: GrantRequirementBOM,
): Promise<void> {
  // The file slot is keyed by the requested grant. Refuse a checklist that was
  // built for another grant before it can replace or create this grant's read.
  assertRequirementsForGrant(requirements, expectedGrantId);
  const slotKey = await grantRequirementsSlotKey(requirements.grantId);
  const { data: existing, error: readError } = await supabase
    .from("vault_documents")
    .select("id, storage_path")
    .eq("user_id", userId)
    .eq("slot_key", slotKey)
    .maybeSingle();
  if (readError)
    throw new Error(`Could not check for a saved guidelines checklist: ${readError.message}`);

  // A read built from other sources carries no summary of its own. Reuse the
  // saved one, so a second read never wipes the funder's summary from the panel.
  let savedSummary: GrantRequirementBOM | null = null;
  if (!requirements.summaryText && existing?.storage_path) {
    try {
      const { data: previousFile } = await supabase.storage
        .from("vault")
        .download(existing.storage_path);
      if (previousFile) {
        const parsed = grantRequirementBOMSchema.safeParse(JSON.parse(await previousFile.text()));
        if (parsed.success) savedSummary = parsed.data;
      }
    } catch {
      // A missing or unreadable previous copy is not a failed save.
    }
  }
  requirements = carrySavedSummary(requirements, savedSummary);

  const fileName = requirementChecklistFileName(requirements);
  const storagePath = `${userId}/${slotKey}-${crypto.randomUUID()}.txt`;
  const bytes = new TextEncoder().encode(JSON.stringify(requirements, null, 2));
  const { error: uploadError } = await supabase.storage
    .from("vault")
    .upload(storagePath, bytes, { contentType: "text/plain" });
  if (uploadError) {
    throw new Error(
      `The verified guidelines checklist could not be saved to your private Vault: ${uploadError.message}`,
    );
  }

  const indexResult = existing
    ? await supabase
        .from("vault_documents")
        .update({
          file_name: fileName,
          storage_path: storagePath,
          mime_type: "text/plain",
          size_bytes: bytes.byteLength,
          category_tag: "grant_reference",
        })
        .eq("id", existing.id)
        .eq("user_id", userId)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("vault_documents")
        .insert({
          user_id: userId,
          file_name: fileName,
          storage_path: storagePath,
          slot_key: slotKey,
          mime_type: "text/plain",
          size_bytes: bytes.byteLength,
          category_tag: "grant_reference",
        })
        .select("id")
        .single();
  if (indexResult.error || !indexResult.data) {
    const cleanup = await supabase.storage.from("vault").remove([storagePath]);
    if (cleanup.error) {
      throw new Error(
        `The checklist index failed and its unindexed file could not be removed (${cleanup.error.message}).`,
      );
    }
    throw new Error(
      `The verified guidelines checklist could not be indexed in your private Vault: ${indexResult.error?.message ?? "record was not returned"}`,
    );
  }
  if (existing?.storage_path && existing.storage_path !== storagePath) {
    const { error: cleanupError } = await supabase.storage
      .from("vault")
      .remove([existing.storage_path]);
    if (cleanupError) {
      throw new Error(
        `The updated checklist is saved, but its previous Vault file could not be removed (${cleanupError.message}).`,
      );
    }
  }
}

/** Questions the founder pasted from a login-gated portal. */
export function pastedPortalQuestions(
  requirements: GrantRequirementBOM | null,
): NonNullable<GrantRequirementBOM["extractedPrompts"]> {
  return (requirements?.extractedPrompts ?? []).filter((prompt) => prompt.userProvided === true);
}

export function pastedPortalCriteria(
  requirements: GrantRequirementBOM | null,
): NonNullable<GrantRequirementBOM["rubricCriteria"]> {
  return (requirements?.rubricCriteria ?? []).filter((criterion) => criterion.userProvided === true);
}
