import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { probeAgentConnectionStatus } from "./access-status.server";

/**
 * The Settings panel asks whether agent connections can actually finish their
 * OAuth sign-in. Only signed-in applicants may ask; the probe itself reads the
 * project's public OAuth metadata and no applicant data.
 */
export const agentConnectionStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => probeAgentConnectionStatus());
