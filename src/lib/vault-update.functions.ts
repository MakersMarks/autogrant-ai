import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { VAULT_CATEGORIES } from "./grants";
import { updateVaultMetadataForUser } from "./vault-update.server";

const updateVaultFileMetadataInput = z
  .object({
    documentId: z.string().uuid(),
    fileName: z.string().trim().min(1).max(255).optional(),
    slotKey: z.string().trim().min(1).max(120).optional(),
    categoryTag: z.enum(VAULT_CATEGORIES).nullable().optional(),
  })
  .refine(
    (value) =>
      value.fileName !== undefined ||
      value.slotKey !== undefined ||
      value.categoryTag !== undefined,
    "Choose at least one change.",
  );

/** One metadata update path for the Vault viewer and Stark. */
export const updateVaultFileMetadata = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => updateVaultFileMetadataInput.parse(input))
  .handler(({ data, context }) =>
    updateVaultMetadataForUser(context.supabase, context.userId, data),
  );
