import { isAnalyticsOwner } from "./events";

/**
 * The owner's approved writing rules, stored on the owner's own account
 * metadata. No new table and no schema change.
 *
 * Only server code imports this module. A browser never sees the owner address
 * or the stored decisions.
 */

const META_KEY = "autogrant_writer_rules";

/** Every email that counts as the owner. Mirrors the analytics dashboard. */
function ownerEmails(): string[] {
  const configured = (process.env["ANALYTICS_OWNER_EMAILS"] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(["magoneesupport@gmail.com", "jeremiahdaniels95@gmail.com", ...configured])];
}

type AdminUser = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

type Admin = {
  auth: {
    admin: {
      listUsers: (input: { page: number; perPage: number }) => Promise<{
        data?: { users?: AdminUser[] } | null;
        error?: unknown;
      }>;
      getUserById: (id: string) => Promise<{ data?: { user?: AdminUser | null } | null }>;
      updateUserById: (
        id: string,
        input: { user_metadata: Record<string, unknown> },
      ) => Promise<{ error?: unknown }>;
    };
  };
};

async function adminClient(): Promise<Admin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Admin;
}

function approvedFrom(metadata: Record<string, unknown> | null | undefined): string[] {
  const stored = metadata?.[META_KEY];
  if (!stored || typeof stored !== "object") return [];
  const list = (stored as { approved?: unknown }).approved;
  return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
}

function approvalTimesFrom(
  metadata: Record<string, unknown> | null | undefined,
): Record<string, string> {
  const stored = metadata?.[META_KEY];
  if (!stored || typeof stored !== "object") return {};
  const raw = (stored as { approved_at?: unknown }).approved_at;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const times: Record<string, string> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "string" && value.trim()) times[id] = value;
  }
  return times;
}

/** The owner account, or null when it cannot be found. */
async function ownerAccount(client: Admin): Promise<AdminUser | null> {
  const { data } = await client.auth.admin.listUsers({ page: 1, perPage: 200 });
  const users = data?.users ?? [];
  return users.find((user) => isAnalyticsOwner(user.email, ownerEmails())) ?? null;
}

/** The approved rule ids, or an empty list when the owner cannot be read. */
export async function ownerRuleIds(): Promise<string[]> {
  try {
    const client = await adminClient();
    const owner = await ownerAccount(client);
    return approvedFrom(owner?.user_metadata);
  } catch {
    return [];
  }
}

/** When each approved rule was last approved, for the before/after check. */
export async function ownerRuleApprovalTimes(): Promise<Record<string, string>> {
  try {
    const client = await adminClient();
    const owner = await ownerAccount(client);
    return approvalTimesFrom(owner?.user_metadata);
  } catch {
    return {};
  }
}

/** True when this verified account is the owner. */
export function isOwnerEmail(email: string): boolean {
  return isAnalyticsOwner(email, ownerEmails());
}

/**
 * Save the owner's decisions on the owner's own account. The caller has already
 * checked the account, so this writes to that account only.
 */
export async function saveOwnerRuleIds(userId: string, ids: readonly string[]): Promise<string[]> {
  const client = await adminClient();
  const { data } = await client.auth.admin.getUserById(userId);
  const metadata = data?.user?.user_metadata ?? {};
  const next = [...new Set(ids.filter((id) => typeof id === "string" && id.trim()))];
  const now = new Date().toISOString();
  const prior = approvalTimesFrom(metadata);
  const approvedAt: Record<string, string> = {};
  for (const id of next) approvedAt[id] = prior[id] ?? now;
  const { error } = await client.auth.admin.updateUserById(userId, {
    user_metadata: {
      ...metadata,
      [META_KEY]: { approved: next, approved_at: approvedAt, updated_at: now },
    },
  });
  if (error) throw new Error("The decision could not be saved.");
  return next;
}
