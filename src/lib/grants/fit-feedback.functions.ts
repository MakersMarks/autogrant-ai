import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sanitizeEvent, type AnalyticsEvent } from "@/lib/analytics/events";
import { grantFitSignals, type FitFeedbackSignal } from "./fit-feedback";

type LooseClient = {
  from: import("@supabase/supabase-js").SupabaseClient["from"];
};

function rowToEvent(row: Record<string, unknown>): AnalyticsEvent | null {
  const properties = (row["properties"] ?? {}) as Record<string, unknown>;
  const clean = sanitizeEvent({
    sessionId: row["session_id"],
    visitorId: properties["visitorId"],
    userId: row["user_id"],
    eventType: row["event_type"],
    eventName: row["event_name"],
    path: row["path"],
    properties,
  });
  const id = String(row["id"] ?? "");
  const createdAt = String(row["created_at"] ?? "");
  if (!clean || !id || !createdAt) return null;
  return { ...clean, id, createdAt };
}

/**
 * Aggregate "Not a fit" reasons from all founders. The caller must be signed
 * in. Only per-grant counts and sector counts leave the server; no account,
 * session, visitor id, or founder text is returned.
 */
export const getGrantFitSignals = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<{ ok: boolean; signals: FitFeedbackSignal[] }> => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as unknown as LooseClient;
      const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
      const rows: Array<Record<string, unknown>> = [];
      for (let offset = 0; offset <= 4_000; offset += 1_000) {
        const { data: page, error } = await admin
          .from("analytics_events")
          .select("id,event_type,event_name,path,session_id,user_id,properties,created_at")
          .eq("event_name", "grant_not_a_fit")
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .range(offset, offset + 999);
        if (error) return { ok: false, signals: [] };
        rows.push(...((page ?? []) as Array<Record<string, unknown>>));
        if (!page || page.length < 1_000) break;
      }
      const events = rows
        .map(rowToEvent)
        .filter((event): event is AnalyticsEvent => event !== null);
      return { ok: true, signals: grantFitSignals(events) };
    } catch {
      return { ok: false, signals: [] };
    }
  });
