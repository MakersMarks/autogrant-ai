import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { lookupFunderHistoryWithFallback } from "./funder-history-lookup";

/**
 * Funder history with no applicant work. Candid runs only when the owner has a
 * subscription key. Without a key, or after any Candid failure, the free IRS
 * 990-PF source runs. No result is ever invented.
 */
export const lookupFunderHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        funderName: z.string().trim().min(2).max(160),
        funderType: z.string().trim().max(40).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) =>
    lookupFunderHistoryWithFallback(data, {
      candidKey: process.env["CANDID_API_KEY"]?.trim(),
    }),
  );
