/**
 * Server-only response to an unauthorized attempt on the owner analytics page.
 *
 * It flags the signed-in account, keeps the last incidents on that account's
 * auth metadata (no schema change, no new table) and emails the owner through
 * Resend, which is independent of Lovable. A missing key is not an error: the
 * flag and the refusal still happen, and the caller reports that the email was
 * not sent.
 */

type AdminUser = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

type AdminAuth = {
  getUserById: (id: string) => Promise<{
    data: { user: AdminUser | null };
    error?: { message: string } | null;
  }>;
  listUsers: (input: { page: number; perPage: number }) => Promise<{
    data: { users: AdminUser[] };
    error?: { message: string } | null;
  }>;
  updateUserById: (
    id: string,
    attributes: { user_metadata: Record<string, unknown> },
  ) => Promise<{ error?: { message: string } | null }>;
};

type AdminClient = {
  auth: { admin: AdminAuth };
};

export type AttemptRecord = {
  at: string;
  path: string;
  reason: string;
  userAgent: string;
};

export type AttemptResult = {
  flagged: boolean;
  flaggedEmail: string;
  /** True when the owner's own alert inbox was updated, so the board shows it. */
  inboxSaved: boolean;
  alertSent: boolean;
  alertReason: string;
};

/** One blocked attempt, as the owner sees it on the analytics tab. */
export type OwnerAlert = {
  at: string;
  email: string;
  userId: string;
  path: string;
  reason: string;
  /** Null until the owner marks the alert as read. */
  readAt: string | null;
};

export type OwnerInbox = {
  alerts: OwnerAlert[];
  /** False when the inbox could not be read, so the page says so. */
  available: boolean;
};

export const SECURITY_METADATA_KEY = "autogrant_security";
export const OWNER_INBOX_METADATA_KEY = "autogrant_owner_inbox";
export const FLAG_REASON = "Unauthorized attempt to access /admin/analytics";

// Loaded lazily so the client bundle never pulls in a server-only client.
async function admin(): Promise<AdminClient> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as AdminClient;
}

function ownerInbox(): string {
  return (process.env["ANALYTICS_OWNER_EMAIL"] ?? "magoneesupport@gmail.com").trim().toLowerCase();
}

/** Mark the account and append the incident to its metadata, keeping the last ten. */
export async function flagAccount(
  userId: string,
  existingEmail: string,
  attempt: AttemptRecord,
): Promise<{ flagged: boolean; email: string }> {
  let client: AdminClient;
  try {
    client = await admin();
  } catch {
    return { flagged: false, email: existingEmail.trim().toLowerCase() };
  }
  let email = existingEmail.trim().toLowerCase();
  let metadata: Record<string, unknown> = {};
  try {
    const { data } = await client.auth.admin.getUserById(userId);
    email = String(data?.user?.email ?? email)
      .trim()
      .toLowerCase();
    metadata = data?.user?.user_metadata ?? {};
  } catch {
    // Keep the verified email from the token and the empty metadata.
  }
  const previous = metadata[SECURITY_METADATA_KEY];
  const priorIncidents =
    previous &&
    typeof previous === "object" &&
    Array.isArray((previous as { incidents?: unknown }).incidents)
      ? ((previous as { incidents?: unknown[] }).incidents ?? []).slice(-9)
      : [];
  const record = {
    ...metadata,
    [SECURITY_METADATA_KEY]: {
      is_flagged: true,
      flag_reason: FLAG_REASON,
      flagged_at: attempt.at,
      incidents: [...priorIncidents, attempt],
    },
  };
  try {
    const { error } = await client.auth.admin.updateUserById(userId, { user_metadata: record });
    return { flagged: !error, email };
  } catch {
    return { flagged: false, email };
  }
}

function alertBody(email: string, userId: string, attempt: AttemptRecord): string {
  return [
    "An account that is not the owner tried to open the private analytics dashboard.",
    "",
    `Offending account: ${email || "email not available"}`,
    `User ID: ${userId}`,
    `Time: ${attempt.at} (UTC)`,
    `Path: ${attempt.path}`,
    `Details: ${attempt.reason}`,
    `Browser: ${attempt.userAgent || "not recorded"}`,
    "",
    "The request was refused and no analytics data was returned. The account is flagged in Supabase.",
  ].join("\n");
}

/**
 * Send the owner one plain-text email through Resend. Returns a plain reason
 * when it cannot send, so the page can say "email not configured" honestly.
 */
export async function emailOwnerOfAttempt(
  email: string,
  userId: string,
  attempt: AttemptRecord,
): Promise<{ sent: boolean; reason: string }> {
  const key = process.env["RESEND_API_KEY"];
  if (!key) return { sent: false, reason: "RESEND_API_KEY is not set, so no email was sent." };
  const from = process.env["ALERT_FROM_EMAIL"] ?? "AutoGrant Alerts <onboarding@resend.dev>";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [ownerInbox()],
        subject: "AutoGrant Alert: Unauthorized Admin Access Attempt",
        text: alertBody(email, userId, attempt),
      }),
    });
    if (!response.ok) {
      return {
        sent: false,
        reason: `The email service refused the alert (status ${response.status}).`,
      };
    }
    return { sent: true, reason: "" };
  } catch {
    return { sent: false, reason: "The email service could not be reached." };
  }
}

/** Read the owner alerts stored on the owner's auth metadata, newest first. */
function alertsFromMetadata(metadata: Record<string, unknown> | null | undefined): OwnerAlert[] {
  const value = metadata?.[OWNER_INBOX_METADATA_KEY];
  const raw =
    value && typeof value === "object" && Array.isArray((value as { alerts?: unknown }).alerts)
      ? ((value as { alerts: unknown[] }).alerts ?? [])
      : [];
  const alerts: OwnerAlert[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const at = typeof record["at"] === "string" ? record["at"] : "";
    if (!at) continue;
    alerts.push({
      at,
      email: typeof record["email"] === "string" ? record["email"] : "",
      userId: typeof record["userId"] === "string" ? record["userId"] : "",
      path: typeof record["path"] === "string" ? record["path"] : "/admin/analytics",
      reason: typeof record["reason"] === "string" ? record["reason"] : FLAG_REASON,
      readAt: typeof record["readAt"] === "string" ? record["readAt"] : null,
    });
  }
  return alerts.slice(-10);
}

/** Find the owner account from the configured inbox address (auth metadata only). */
async function findOwnerId(client: AdminClient, email: string): Promise<string | null> {
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1_000 });
    if (error) return null;
    const users = data?.users ?? [];
    const match = users.find(
      (user) =>
        String(user.email ?? "")
          .trim()
          .toLowerCase() === email,
    );
    if (match?.id) return match.id;
    if (users.length < 1_000) break;
  }
  return null;
}

/** Copy the blocked attempt to the owner's in-app inbox, keeping the last ten. */
async function saveOwnerAlert(client: AdminClient, alert: OwnerAlert): Promise<boolean> {
  try {
    const ownerId = await findOwnerId(client, ownerInbox());
    if (!ownerId) return false;
    const { data } = await client.auth.admin.getUserById(ownerId);
    const previous = alertsFromMetadata(data?.user?.user_metadata).filter(
      (entry) => entry.at !== alert.at || entry.userId !== alert.userId,
    );
    const alerts = [...previous, alert].slice(-10);
    const { error } = await client.auth.admin.updateUserById(ownerId, {
      user_metadata: { [OWNER_INBOX_METADATA_KEY]: { alerts } },
    });
    return !error;
  } catch {
    return false;
  }
}

/** The owner's inbox for the analytics tab. A failed read is not an empty inbox. */
export async function readOwnerInbox(ownerId: string): Promise<OwnerInbox> {
  try {
    const client = await admin();
    const { data, error } = await client.auth.admin.getUserById(ownerId);
    if (error) return { alerts: [], available: false };
    return { alerts: alertsFromMetadata(data?.user?.user_metadata).reverse(), available: true };
  } catch {
    return { alerts: [], available: false };
  }
}

/** Mark every unread owner alert as read; returns how many changed. */
export async function acknowledgeOwnerAlerts(ownerId: string): Promise<{ cleared: number }> {
  try {
    const client = await admin();
    const { data } = await client.auth.admin.getUserById(ownerId);
    const alerts = alertsFromMetadata(data?.user?.user_metadata);
    const now = new Date().toISOString();
    let cleared = 0;
    const next = alerts.map((entry) => {
      if (entry.readAt) return entry;
      cleared += 1;
      return { ...entry, readAt: now };
    });
    if (!cleared) return { cleared: 0 };
    const { error } = await client.auth.admin.updateUserById(ownerId, {
      user_metadata: { [OWNER_INBOX_METADATA_KEY]: { alerts: next } },
    });
    return { cleared: error ? 0 : cleared };
  } catch {
    return { cleared: 0 };
  }
}

/**
 * Flag, then alert. Never throws: a refusal must not depend on either step.
 * The in-app inbox is written before the email, so the owner still sees the
 * attempt when no email key is set.
 */
export async function recordUnauthorizedAttempt(input: {
  userId: string;
  email: string;
  path: string;
  userAgent: string;
}): Promise<AttemptResult> {
  const attempt: AttemptRecord = {
    at: new Date().toISOString(),
    path: input.path,
    reason: FLAG_REASON,
    userAgent: input.userAgent.slice(0, 200),
  };
  const flagged = await flagAccount(input.userId, input.email, attempt);
  const email = flagged.email || input.email;
  let inboxSaved = false;
  try {
    const client = await admin();
    inboxSaved = await saveOwnerAlert(client, {
      at: attempt.at,
      email,
      userId: input.userId,
      path: attempt.path,
      reason: attempt.reason,
      readAt: null,
    });
  } catch {
    inboxSaved = false;
  }
  const alert = await emailOwnerOfAttempt(email, input.userId, attempt);
  return {
    flagged: flagged.flagged,
    flaggedEmail: email,
    inboxSaved,
    alertSent: alert.sent,
    alertReason: alert.reason,
  };
}
