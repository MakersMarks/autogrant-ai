import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  cleanVisitorId,
  isAnalyticsOwner,
  isOurSiteHost,
  isPreviewHost,
  isTestAccountEmail,
  ourSiteHosts,
  sanitizeEvent,
  siteVisitSummary,
  visitorReport,
  type AnalyticsEvent,
  type AnalyticsEventInput,
} from "./events";
import {
  applicationSummary,
  founderSummary,
  signupRows,
  type ApplicationSummary,
  type FounderRow,
  type FounderSummary,
  type SignupProfile,
  type SignupRow,
  type SignupUser,
} from "./board";
import {
  acknowledgeOwnerAlerts as markOwnerAlertsRead,
  readOwnerInbox,
  recordUnauthorizedAttempt,
} from "./owner-alert";
import { snapshotDirectoryRows } from "@/lib/grants/public-directory-snapshot";
import { isConfirmedOpenOpportunity } from "@/lib/grants/opportunity-status";

type DirectoryFacts = { programs: number; largestAward: number | null; programsWithAward: number };

function directoryFacts(): DirectoryFacts {
  const rows = snapshotDirectoryRows().filter(isConfirmedOpenOpportunity);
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

/**
 * The one account used for product testing. It is never counted as a founder,
 * so the owner's numbers show real people only.
 */
const TEST_ACCOUNT_EMAIL = "qa.autogrant.20261213@example.com";

function testAccountEmails(): string[] {
  const configured = (process.env["ANALYTICS_TEST_EMAILS"] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set([TEST_ACCOUNT_EMAIL, ...configured])];
}

/** Every account left out of the numbers: the owners and the test accounts. */
function excludedEmails(): string[] {
  return [...new Set([...ownerEmails(), ...testAccountEmails()])];
}

/** True for an owner or a test account, from its verified email. */
function isLeftOut(email: string): boolean {
  return isAnalyticsOwner(email, ownerEmails()) || isTestAccountEmail(email);
}

/** The address the dashboard shows as the owner. */
function ownerEmail(): string {
  return (process.env["ANALYTICS_OWNER_EMAIL"] ?? ownerEmails()[0] ?? "").trim().toLowerCase();
}

/** The generated Supabase types do not know this table until Lovable creates it. */
type LooseClient = {
  from: import("@supabase/supabase-js").SupabaseClient["from"];
  auth: {
    getUser: (token: string) => Promise<{ data: { user: { id?: string } | null } }>;
    admin: {
      getUserById: (id: string) => Promise<{ data: { user: { email?: string } | null } }>;
      listUsers: (input?: { page?: number; perPage?: number }) => Promise<{
        data: { users?: Array<Record<string, unknown>> } | null;
        error?: unknown;
      }>;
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
    return String(data?.user?.email ?? "")
      .trim()
      .toLowerCase();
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
      .in("email", excludedEmails())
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
  const unknown = [...new Set(candidates)].filter((id) => Boolean(id) && !ids.has(id));
  // A report reads a bounded window, so 200 lookups cover it.
  await Promise.all(
    unknown.slice(0, 200).map(async (id) => {
      if (isLeftOut(await accountEmail(admin, id))) ids.add(id);
    }),
  );
  return ids;
}

function rowToEvent(row: Record<string, unknown>): AnalyticsEvent | null {
  const properties = (row["properties"] ?? {}) as Record<string, unknown>;
  const clean = sanitizeEvent({
    sessionId: row["session_id"],
    visitorId: properties["visitorId"],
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
    // The address that served this page. When the same app runs on two hosts,
    // each visit is stored with the host that wrote it, so one report can show
    // both sites without guessing which number came from where.
    let site: string | null = null;
    try {
      const request = getRequest();
      const host = (request?.headers.get("host") ?? "").trim().toLowerCase();
      // A Lovable preview build or a local dev address is testing, not real
      // use, so its events are dropped at the door and never stored.
      if (isPreviewHost(host)) return { recorded: 0, reason: "" };
      if (/^[a-z0-9.-]{3,120}$/u.test(host)) site = host;
      const token = request?.headers.get("authorization")?.replace(/^Bearer\s+/iu, "") ?? "";
      const header = request?.headers.get("cf-ipcountry")?.toUpperCase() ?? "";
      if (/^[A-Z]{2}$/u.test(header)) country = header;
      if (token) {
        const admin = await adminClient();
        const { data: found } = await admin.auth.getUser(token);
        userId = found?.user?.id ?? null;
        // The owner's own use and every test account are not traffic and not a
        // funnel step, so the event is dropped at the door instead of stored.
        if (userId && isLeftOut(await accountEmail(admin, userId))) {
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
          properties: {
            ...(event.properties ?? {}),
            ...(event.visitorId ? { visitorId: event.visitorId } : {}),
            ...(country ? { country } : {}),
            ...(site ? { site } : {}),
          },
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
    let email = String(claims?.email ?? "")
      .trim()
      .toLowerCase();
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
        email = String(found?.user?.email ?? "")
          .trim()
          .toLowerCase();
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
            reason:
              error.code === "42P01"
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
      const allEvents = rows
        .map(rowToEvent)
        .filter((event): event is AnalyticsEvent => event !== null)
        .filter((event) => !event.userId || !excludedUserIds.has(event.userId));
      // Every traffic number on the board counts only visits served by our two
      // live sites. Preview builds, other hosts and untagged visits are listed
      // so the owner sees what was left out.
      const siteVisits = siteVisitSummary(allEvents);
      const events = allEvents.filter((event) =>
        isOurSiteHost(String(event.properties?.["site"] ?? "")),
      );
      const visitors = visitorReport(events, await priorVisitorIds(admin, since));
      const [founders, applications, inbox, signups] = await Promise.all([
        readFounders(admin, since, excludedUserIds),
        readApplications(admin, excludedUserIds),
        readOwnerInbox(context.userId),
        readSignups(admin, excludedUserIds),
      ]);
      return {
        ok: true,
        configured: true,
        status: 200,
        reason: "",
        events,
        siteVisits,
        siteHosts: ourSiteHosts(),
        visitors,
        founders,
        applications,
        signups,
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
 * Visitor ids that already appeared in events stored before the window, from
 * our live sites only. Bounded to 10,000 older rows so a report stays fast.
 */
async function priorVisitorIds(admin: LooseClient, before: string): Promise<Set<string>> {
  const ids = new Set<string>();
  try {
    for (let offset = 0; offset < 10_000; offset += 1_000) {
      const { data: page, error } = await admin
        .from("analytics_events")
        .select("properties")
        .lt("created_at", before)
        .order("created_at", { ascending: false })
        .range(offset, offset + 999);
      if (error) break;
      for (const row of (page ?? []) as Array<Record<string, unknown>>) {
        const properties = (row?.["properties"] ?? {}) as Record<string, unknown>;
        if (!isOurSiteHost(String(properties["site"] ?? ""))) continue;
        const id = cleanVisitorId(properties["visitorId"]);
        if (id) ids.add(id);
      }
      if (!page || page.length < 1_000) break;
    }
  } catch {
    // No older history could be read: every visitor in the window reads as new.
  }
  return ids;
}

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

/**
 * Every account that signed up, newest first: the auth record gives the email,
 * the signup name and the date, and the saved profile gives the business type.
 * An account without a profile row still appears, because it still signed up.
 * A failed read returns null so the panel says so instead of showing zero.
 */
async function readSignups(
  admin: LooseClient,
  excludedUserIds: ReadonlySet<string>,
): Promise<SignupRow[] | null> {
  try {
    const users: SignupUser[] = [];
    // PostgREST caps each page at 1,000 rows; five pages cover 5,000 accounts.
    for (let page = 1; page <= 5; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1_000 });
      if (error) return null;
      const list = data?.users ?? [];
      for (const user of list) {
        const id = String(user["id"] ?? "");
        if (!id || excludedUserIds.has(id)) continue;
        const meta = (user["user_metadata"] ?? {}) as Record<string, unknown>;
        users.push({
          id,
          email: String(user["email"] ?? ""),
          name: String(meta["full_name"] ?? meta["name"] ?? ""),
          createdAt: user["created_at"] ? String(user["created_at"]) : null,
        });
      }
      if (list.length < 1_000) break;
    }
    const profiles = await readSignupProfiles(admin);
    if (!profiles) return signupRows(users, []);
    const wanted = new Set(users.map((user) => user.id));
    return signupRows(
      users,
      profiles.filter((profile) => wanted.has(profile.id)),
    );
  } catch {
    return null;
  }
}

async function readSignupProfiles(admin: LooseClient): Promise<SignupProfile[] | null> {
  try {
    const rows: SignupProfile[] = [];
    for (let offset = 0; offset <= 5_000; offset += 1_000) {
      const { data: page, error } = await admin
        .from("profiles")
        .select("id, industry, sector_code, project_name, onboarded")
        .order("created_at", { ascending: true })
        .range(offset, offset + 999);
      if (error) return null;
      for (const row of page ?? []) {
        const id = String(row?.["id"] ?? "");
        if (!id) continue;
        rows.push({
          id,
          industry: row?.["industry"] ? String(row["industry"]) : null,
          sectorCode: row?.["sector_code"] ? String(row["sector_code"]) : null,
          projectName: row?.["project_name"] ? String(row["project_name"]) : null,
          onboarded: row?.["onboarded"] === true,
        });
      }
      if (!page || page.length < 1_000) break;
    }
    return rows;
  } catch {
    return null;
  }
}

async function readApplications(
  admin: LooseClient,
  excludedUserIds: ReadonlySet<string>,
): Promise<ApplicationSummary | null> {
  try {
    const rows: Array<{
      userId: string | null;
      status: string | null;
      narrativeLength: number;
      createdAt: string | null;
    }> = [];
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
  .inputValidator((input) =>
    z
      .object({})
      .passthrough()
      .parse(input ?? {}),
  )
  .handler(async ({ context }) => {
    const claims = context.claims as { email?: unknown } | undefined;
    let email = String(claims?.email ?? "")
      .trim()
      .toLowerCase();
    if (!email) {
      try {
        const admin = await adminClient();
        const { data: found } = await admin.auth.admin.getUserById(context.userId);
        email = String(found?.user?.email ?? "")
          .trim()
          .toLowerCase();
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
  .inputValidator((input) =>
    z
      .object({})
      .passthrough()
      .parse(input ?? {}),
  )
  .handler(async ({ context }) => {
    const claims = context.claims as { email?: unknown } | undefined;
    let email = String(claims?.email ?? "")
      .trim()
      .toLowerCase();
    if (!email) {
      try {
        const admin = await adminClient();
        const { data: found } = await admin.auth.admin.getUserById(context.userId);
        email = String(found?.user?.email ?? "")
          .trim()
          .toLowerCase();
      } catch {
        return { owner: false };
      }
    }
    return { owner: isAnalyticsOwner(email, ownerEmails()) };
  });
