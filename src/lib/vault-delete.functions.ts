import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { deleteVaultForUser } from "./vault-delete.server";

const deleteVaultFileInput = z.object({ documentId: z.string().uuid() });

/** One deletion path for the Vault UI and Stark, with the same ownership checks. */
export const deleteVaultFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => deleteVaultFileInput.parse(input))
  .handler(({ data, context }) =>
    deleteVaultForUser(context.supabase, context.userId, data.documentId),
  );
