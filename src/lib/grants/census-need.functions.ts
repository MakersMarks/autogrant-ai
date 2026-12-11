import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { lookupCensusNeed } from "./census-need";

/** Local need figures for the signed-in applicant's state and county. */
export const lookupCensusNeedServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        state: z.string().trim().length(2),
        county: z.string().trim().max(100).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => lookupCensusNeed({ state: data.state, county: data.county }));
