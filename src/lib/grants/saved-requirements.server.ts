import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { grantRequirementBOMSchema, type GrantRequirementBOM } from "@/lib/ai/rfp-parser";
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
