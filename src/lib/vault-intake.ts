import { supabase } from "@/integrations/supabase/client";
import type { IntakeAnalysis } from "@/lib/ai/intake-classification";
import { vaultMimeTypeForFileName, validateVaultFile } from "@/lib/grants";
import type { VaultDocument } from "./vault";

export type StagedVaultIntake = {
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

export type VaultUploadResult = {
  ok: boolean;
  doc?: VaultDocument;
  analysis?: IntakeAnalysis;
  /** Labels of the details that were added to an empty profile field. */
  appliedFacts?: string[];
  error?: string;
  reason?: "cancelled" | "save_timeout";
};

function extension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0
    ? fileName
        .slice(dot)
        .toLowerCase()
        .replace(/[^a-z0-9.]/g, "")
    : "";
}

/**
 * Put the file in a private, user-scoped staging prefix. It is not a Vault
 * document yet: no database row exists, and the file is removed if the review
 * rejects it or the applicant cancels.
 */
export async function stageVaultIntakeFile(file: File): Promise<StagedVaultIntake> {
  const validationError = validateVaultFile(file);
  if (validationError) throw new Error(validationError);

  const mimeType = vaultMimeTypeForFileName(file.name);
  if (!mimeType) throw new Error("This file type cannot be read yet.");

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError) throw new Error(`Could not verify your account: ${authError.message}`);
  if (!user) throw new Error("Please sign in before adding a document.");

  const storagePath = `${user.id}/intake/${crypto.randomUUID()}${extension(file.name)}`;
  const { error } = await supabase.storage.from("vault").upload(storagePath, file, {
    contentType: mimeType,
  });
  if (error) throw new Error(`The document could not be staged for review: ${error.message}`);

  return { storagePath, fileName: file.name, mimeType, sizeBytes: file.size };
}

export async function discardVaultIntakeFile(storagePath: string): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !storagePath.startsWith(`${user.id}/intake/`)) return;
  await supabase.storage.from("vault").remove([storagePath]);
}
