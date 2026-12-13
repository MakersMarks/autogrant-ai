import { isAnalyticsOwner } from "./events";

/**
 * The owner's approved learning rules, stored on the owner's own account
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
  const { error } = await client.auth.admin.updateUserById(userId, {
    user_metadata: {
      ...metadata,
      [META_KEY]: { approved: next, updated_at: new Date().toISOString() },
    },
  });
  if (error) throw new Error("The decision could not be saved.");
  return next;
}
