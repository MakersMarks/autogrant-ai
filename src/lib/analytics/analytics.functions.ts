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
import {
  applicationSummary,
  founderSummary,
  type ApplicationSummary,
  type FounderRow,
  type FounderSummary,
} from "./board";
import {
  acknowledgeOwnerAlerts as markOwnerAlertsRead,
  readOwnerInbox,
  recordUnauthorizedAttempt,
} from "./owner-alert";
import { directoryPreviewPrograms } from "@/lib/grants/directory";

type DirectoryFacts = { programs: number; largestAward: number | null; programsWithAward: number };

function directoryFacts(): DirectoryFacts {
  const rows = directoryPreviewPrograms();
  let largest: number | null = null;
  let withAward = 0;
  for (const row of rows) {
    if (typeof row.amount_max !== "number" || row.amount_max <= 0) continue;
    withAward += 1;
    largest = largest === null ? row.amount_max : Math.max(largest, row.amount_max);
  }
  return { programs: rows.length, largestAward: largest, programsWithAward: withAward };
}

/**
 * Every email that counts as the owner. The two personal addresses always
 * count, and ANALYTICS_OWNER_EMAILS can add more when the owner sets it.
 */
function ownerEmails(): string[] {
  const configured = (process.env["ANALYTICS_OWNER_EMAILS"] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(["magoneesupport@gmail.com", "jeremiahdaniels95@gmail.com", ...configured])];
}

/** The address the dashboard shows as the owner. */
function ownerEmail(): string {
  return (process.env["ANALYTICS_OWNER_EMAIL"] ?? ownerEmails()[0] ?? "").trim().toLowerCase();
}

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

/** The email on a verified account, or an empty string when it cannot be read. */
async function accountEmail(admin: LooseClient, userId: string): Promise<string> {
  try {
    const { data } = await admin.auth.admin.getUserById(userId);
    return String(data?.user?.email ?? "").trim().toLowerCase();
  } catch {
    return "";
  }
}

/**
 * The owner account ids, read from the profile rows that name an owner email.
 * The owner's own visits and drafts never enter the numbers, so every report
 * filters them out. An empty list only means nothing can be filtered.
 */
async function ownerUserIds(admin: LooseClient): Promise<string[]> {
  try {
    const { data } = await admin
      .from("profiles")
      .select("id, email")
      .in("email", ownerEmails())
      .limit(50);
    const ids = new Set<string>();
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const id = String(row?.["id"] ?? "");
      if (id) ids.add(id);
    }
    return [...ids];
  } catch {
    return [];
  }
}

/**
 * Every owner account id in the window. A profile row gives the usual ids; an
 * account without one is matched on the email its session was verified with.
 */
async function ownerAccountIds(
  admin: LooseClient,
  candidates: Iterable<string>,
): Promise<Set<string>> {
  const ids = new Set(await ownerUserIds(admin));
  const owners = ownerEmails();
  const unknown = [...new Set(candidates)].filter((id) => Boolean(id) && !ids.has(id));
  // A report reads a bounded window, so 200 lookups cover it.
  await Promise.all(
    unknown.slice(0, 200).map(async (id) => {
      if (isAnalyticsOwner(await accountEmail(admin, id), owners)) ids.add(id);
    }),
  );
  return ids;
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
        // The owner's own use of the product is not traffic and not a funnel
        // step, so the event is dropped at the door instead of stored.
        if (userId && isAnalyticsOwner(await accountEmail(admin, userId), ownerEmails())) {
          return { recorded: 0, reason: "" };
        }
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
    const claims = context.claims as { email?: unknown } | undefined;
    let email = String(claims?.email ?? "").trim().toLowerCase();
    let admin: LooseClient;
    try {
      admin = await adminClient();
    } catch {
      return {
        ok: false,
        configured: false,
        status: 503,
        reason: "Analytics is not set up yet.",
        events: [],
        founders: null,
        applications: null,
        directory: null,
        security: null,
      };
    }
    if (!email) {
      try {
        const { data: found } = await admin.auth.admin.getUserById(context.userId);
        email = String(found?.user?.email ?? "").trim().toLowerCase();
      } catch {
        // Fall through to the refusal below.
      }
    }
    if (!isAnalyticsOwner(email, ownerEmails())) {
      // Anyone else is refused before a single row is read, and the attempt is
      // flagged on their account with an email to the owner. Nothing about the
      // dashboard is returned, not even a count.
      const request = (() => {
        try {
          return getRequest();
        } catch {
          return undefined;
        }
      })();
      const security = await recordUnauthorizedAttempt({
        userId: context.userId,
        email,
        path: "/admin/analytics",
        userAgent: request?.headers.get("user-agent") ?? "",
      });
      return {
        ok: false,
        configured: true,
        status: 403,
        reason: "This dashboard is private. Your account was flagged and the owner was notified.",
        events: [],
        founders: null,
        applications: null,
        directory: null,
        security,
      };
    }

    // Rows the owner's own accounts left behind in earlier windows stay in the
    // table, so the report drops them here instead of counting them.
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
            status: 503,
            reason: error.code === "42P01"
              ? "The analytics table is not created yet."
              : "Analytics could not be read just now.",
            events: [],
            founders: null,
            applications: null,
            directory: null,
            security: null,
          };
        }
        if (offset === 10_000 && page?.length) {
          return {
            ok: false,
            configured: true,
            status: 413,
            reason: "This window has too many events. Choose a shorter date range.",
            events: [],
            founders: null,
            applications: null,
            directory: null,
            security: null,
          };
        }
        rows.push(...(page ?? []));
        if (!page || page.length < 1_000) break;
      }
      const excludedUserIds = await ownerAccountIds(
        admin,
        rows.map((row) => String(row["user_id"] ?? "")),
      );
      const events = rows
        .map(rowToEvent)
        .filter((event): event is AnalyticsEvent => event !== null)
        .filter((event) => !event.userId || !excludedUserIds.has(event.userId));
      const [founders, applications, inbox] = await Promise.all([
        readFounders(admin, since, excludedUserIds),
        readApplications(admin, excludedUserIds),
        readOwnerInbox(context.userId),
      ]);
      return {
        ok: true,
        configured: true,
        status: 200,
        reason: "",
        events,
        founders,
        applications,
        directory: directoryFacts(),
        security: null,
        inbox,
        ownerEmail: ownerEmail(),
        // Email alerts need a key the owner has not added yet. The board says so.
        emailAlerts: Boolean(process.env["RESEND_API_KEY"]),
      };
    } catch {
      return {
        ok: false,
        configured: false,
        status: 503,
        reason: "Analytics is not set up yet.",
        events: [],
        founders: null,
        applications: null,
        directory: null,
        security: null,
      };
    }
  });

/**
 * Founder profiles, read on the server with the service role. A failed read
 * returns null so the page says "not available", never a zero that looks real.
 */
async function readFounders(
  admin: LooseClient,
  since: string,
  excludedUserIds: ReadonlySet<string>,
): Promise<FounderSummary | null> {
  try {
    const rows: FounderRow[] = [];
    for (let offset = 0; offset <= 5_000; offset += 1_000) {
      const { data: page, error } = await admin
        .from("profiles")
        .select(
          "id, entity_type, sector_code, funding_goal, demographics, onboarded, created_at, ein, uei, formation_date, business_address, naics_code",
        )
        .order("created_at", { ascending: true })
        .range(offset, offset + 999);
      if (error) return null;
      for (const row of page ?? []) {
        const id = String(row?.["id"] ?? "");
        if (!id || excludedUserIds.has(id)) continue;
        rows.push({
          id,
          entityType: row?.["entity_type"] ? String(row["entity_type"]) : null,
          sectorCode: row?.["sector_code"] ? String(row["sector_code"]) : null,
          goal: row?.["funding_goal"] ? String(row["funding_goal"]) : null,
          demographics: Array.isArray(row?.["demographics"])
            ? (row["demographics"] as unknown[]).map((value) => String(value))
            : [],
          onboarded: row?.["onboarded"] === true,
          createdAt: row?.["created_at"] ? String(row["created_at"]) : null,
          ein: row?.["ein"] ? String(row["ein"]) : null,
          uei: row?.["uei"] ? String(row["uei"]) : null,
          formationDate: row?.["formation_date"] ? String(row["formation_date"]) : null,
          businessAddress: row?.["business_address"] ? String(row["business_address"]) : null,
          naicsCode: row?.["naics_code"] ? String(row["naics_code"]) : null,
        });
      }
      if (!page || page.length < 1_000) break;
    }
    return founderSummary(rows, since);
  } catch {
    return null;
  }
}

async function readApplications(
  admin: LooseClient,
  excludedUserIds: ReadonlySet<string>,
): Promise<ApplicationSummary | null> {
  try {
    const rows: Array<{ userId: string | null; status: string | null; narrativeLength: number; createdAt: string | null }> = [];
    for (let offset = 0; offset <= 5_000; offset += 1_000) {
      const { data: page, error } = await admin
        .from("applications")
        .select("user_id, status, narrative, created_at")
        .order("created_at", { ascending: true })
        .range(offset, offset + 999);
      if (error) return null;
      for (const row of page ?? []) {
        const owner = row?.["user_id"] ? String(row["user_id"]) : null;
        if (owner && excludedUserIds.has(owner)) continue;
        rows.push({
          userId: owner,
          status: row?.["status"] ? String(row["status"]) : null,
          narrativeLength: String(row?.["narrative"] ?? "").length,
          createdAt: row?.["created_at"] ? String(row["created_at"]) : null,
        });
      }
      if (!page || page.length < 1_000) break;
    }
    return applicationSummary(rows);
  } catch {
    return null;
  }
}

/**
 * Mark the owner's blocked-attempt alerts as read. Refuses every other account,
 * so only the owner can clear the inbox.
 */
export const acknowledgeOwnerAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({}).passthrough().parse(input ?? {}))
  .handler(async ({ context }) => {
    const claims = context.claims as { email?: unknown } | undefined;
    let email = String(claims?.email ?? "").trim().toLowerCase();
    if (!email) {
      try {
        const admin = await adminClient();
        const { data: found } = await admin.auth.admin.getUserById(context.userId);
        email = String(found?.user?.email ?? "").trim().toLowerCase();
      } catch {
        return { cleared: 0 };
      }
    }
    if (!isAnalyticsOwner(email, ownerEmails())) return { cleared: 0 };
    return markOwnerAlertsRead(context.userId);
  });

/**
 * Whether the signed-in account owns the analytics page. The workspace rail calls
 * it to decide about one button; opening the page is what the guard checks.
 */
export const ownerAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({}).passthrough().parse(input ?? {}))
  .handler(async ({ context }) => {
    const claims = context.claims as { email?: unknown } | undefined;
    let email = String(claims?.email ?? "").trim().toLowerCase();
    if (!email) {
      try {
        const admin = await adminClient();
        const { data: found } = await admin.auth.admin.getUserById(context.userId);
        email = String(found?.user?.email ?? "").trim().toLowerCase();
      } catch {
        return { owner: false };
      }
    }
    return { owner: isAnalyticsOwner(email, ownerEmails()) };
  });
