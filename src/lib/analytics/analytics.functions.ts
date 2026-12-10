import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  isAnalyticsOwner,
  sanitizeEvent,
  type AnalyticsEvent,
  type AnalyticsEventInput,
} from "./events";

/** The generated Supabase types do not know this table until Lovable creates it. */
type LooseClient = {
  from: (table: string) => any;
  auth: {
    getUser: (token: string) => Promise<{ data: { user: { id?: string } | null } }>;
    admin: {
      getUserById: (id: string) => Promise<{ data: { user: { email?: string } | null } }>;
    };
  };
};

async function adminClient(): Promise<LooseClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as LooseClient;
}

function rowToEvent(row: Record<string, unknown>): AnalyticsEvent | null {
  const clean = sanitizeEvent({
    sessionId: row["session_id"],
    userId: row["user_id"],
    eventType: row["event_type"],
    eventName: row["event_name"],
    path: row["path"],
    referrer: row["referrer"],
    utmSource: row["utm_source"],
    utmMedium: row["utm_medium"],
    utmCampaign: row["utm_campaign"],
    utmTerm: row["utm_term"],
    utmContent: row["utm_content"],
    properties: row["properties"],
  });
  const id = String(row["id"] ?? "");
  const createdAt = String(row["created_at"] ?? "");
  if (!clean || !id || !createdAt) return null;
  return { ...clean, id, createdAt };
}

const recordInput = z.object({
  events: z.array(z.unknown()).max(25),
  sessionId: z.string().max(64).optional(),
});

/**
 * The one write door for analytics. A browser may call it without an account;
 * every event is sanitised, the row count per call is capped, and the author of
 * a call is verified from the bearer token when one is present.
 */
export const recordAnalytics = createServerFn({ method: "POST" })
  .inputValidator((input) => recordInput.parse(input ?? {}))
  .handler(async ({ data }) => {
    const rows = data.events
      .map(sanitizeEvent)
      .filter((event): event is AnalyticsEventInput => event !== null);
    if (!rows.length) return { recorded: 0, reason: "" };

    let userId: string | null = null;
    let country: string | null = null;
    try {
      const request = getRequest();
      const token = request?.headers.get("authorization")?.replace(/^Bearer\s+/iu, "") ?? "";
      const header = request?.headers.get("cf-ipcountry")?.toUpperCase() ?? "";
      if (/^[A-Z]{2}$/u.test(header)) country = header;
      if (token) {
        const admin = await adminClient();
        const { data: found } = await admin.auth.getUser(token);
        userId = found?.user?.id ?? null;
      }
    } catch {
      // No verified caller: the event is kept anonymously.
    }

    try {
      const admin = await adminClient();
      const { error } = await admin.from("analytics_events").insert(
        rows.map((event) => ({
          session_id: event.sessionId,
          user_id: userId,
          event_type: event.eventType,
          event_name: event.eventName,
          path: event.path,
          referrer: event.referrer ?? null,
          utm_source: event.utmSource ?? null,
          utm_medium: event.utmMedium ?? null,
          utm_campaign: event.utmCampaign ?? null,
          utm_term: event.utmTerm ?? null,
          utm_content: event.utmContent ?? null,
          properties: { ...(event.properties ?? {}), ...(country ? { country } : {}) },
        })),
      );
      if (error) return { recorded: 0, reason: "Analytics could not store the events." };
      // Session IDs are untrusted traffic labels, not proof of account ownership.
      // Never reassign earlier visits based on a browser-supplied session ID.
      return { recorded: rows.length, reason: "" };
    } catch {
      return { recorded: 0, reason: "Analytics is not set up yet." };
    }
  });

const loadInput = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
});

/**
 * Owner-only read. The check is on the server against the verified account
 * email; the table itself grants no select policy to browsers.
 */
export const loadAnalytics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => loadInput.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    const ownerEmail = (process.env["ANALYTICS_OWNER_EMAIL"] ?? "magoneesupport@gmail.com")
      .trim()
      .toLowerCase();
    const claims = context.claims as { email?: unknown } | undefined;
    let email = String(claims?.email ?? "").trim().toLowerCase();
    let admin: LooseClient;
    try {
      admin = await adminClient();
    } catch {
      return { ok: false, configured: false, reason: "Analytics is not set up yet.", events: [] };
    }
    if (!email) {
      try {
        const { data: found } = await admin.auth.admin.getUserById(context.userId);
        email = String(found?.user?.email ?? "").trim().toLowerCase();
      } catch {
        // Fall through to the refusal below.
      }
    }
    if (!isAnalyticsOwner(email, ownerEmail)) {
      return { ok: false, configured: true, reason: "Only the owner can read analytics.", events: [] };
    }

    const since = new Date(Date.now() - data.days * 86_400_000).toISOString();
    try {
      const rows: Array<Record<string, unknown>> = [];
      // PostgREST caps each response at 1,000 rows, even with a larger limit.
      for (let offset = 0; offset <= 10_000; offset += 1_000) {
        const { data: page, error } = await admin
          .from("analytics_events")
          .select("*")
          .gte("created_at", since)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(offset, offset + 999);
        if (error) {
          return {
            ok: false,
            configured: false,
            reason: error.code === "42P01"
              ? "The analytics table is not created yet."
              : "Analytics could not be read just now.",
            events: [],
          };
        }
        if (offset === 10_000 && page?.length) {
          return { ok: false, configured: true, reason: "This window has too many events. Choose a shorter date range.", events: [] };
        }
        rows.push(...(page ?? []));
        if (!page || page.length < 1_000) break;
      }
      const events = rows
        .map(rowToEvent)
        .filter((event): event is AnalyticsEvent => event !== null);
      return { ok: true, configured: true, reason: "", events };
    } catch {
      return { ok: false, configured: false, reason: "Analytics is not set up yet.", events: [] };
    }
  });
