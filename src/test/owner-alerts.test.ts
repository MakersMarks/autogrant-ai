import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  users: [] as Array<{ id: string; email?: string; user_metadata?: Record<string, unknown> }>,
  getUserById: vi.fn(),
  listUsers: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    auth: {
      admin: {
        getUserById: state.getUserById,
        listUsers: state.listUsers,
        updateUserById: state.update,
      },
    },
  },
}));

import {
  OWNER_INBOX_METADATA_KEY,
  acknowledgeOwnerAlerts,
  readOwnerInbox,
  recordUnauthorizedAttempt,
} from "@/lib/analytics/owner-alert";

const OWNER = "magoneesupport@gmail.com";

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env["RESEND_API_KEY"];
  state.users = [
    { id: "owner-1", email: OWNER, user_metadata: {} },
    { id: "other-1", email: "other@example.com", user_metadata: {} },
  ];
  state.getUserById.mockImplementation(async (id: string) => ({
    data: { user: state.users.find((user) => user.id === id) ?? null },
  }));
  state.listUsers.mockImplementation(async () => ({
    data: { users: state.users },
    error: null,
  }));
  state.update.mockResolvedValue({ error: null });
});

function inboxOfCall(index: number) {
  const call = state.update.mock.calls[index];
  const metadata = call?.[1]?.user_metadata as Record<string, unknown> | undefined;
  return metadata?.[OWNER_INBOX_METADATA_KEY] as
    | { alerts: Array<Record<string, unknown>> }
    | undefined;
}

describe("owner in-app alerts", () => {
  it("copies a blocked attempt to the owner inbox when no email key is set", async () => {
    const result = await recordUnauthorizedAttempt({
      userId: "other-1",
      email: "other@example.com",
      path: "/admin/analytics",
      userAgent: "vitest",
    });

    expect(result).toMatchObject({
      flagged: true,
      flaggedEmail: "other@example.com",
      inboxSaved: true,
      alertSent: false,
    });
    expect(result.alertReason).toContain("RESEND_API_KEY");

    const ownerCall = state.update.mock.calls.findIndex((call) => call[0] === "owner-1");
    expect(ownerCall).toBeGreaterThanOrEqual(0);
    const alerts = inboxOfCall(ownerCall)?.alerts ?? [];
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      email: "other@example.com",
      userId: "other-1",
      path: "/admin/analytics",
      readAt: null,
    });
  });

  it("reads the inbox newest first and marks unread alerts as read", async () => {
    const older = {
      at: "2026-12-09T08:00:00.000Z",
      email: "first@example.com",
      userId: "user-1",
      path: "/admin/analytics",
      reason: "Unauthorized attempt to access /admin/analytics",
      readAt: null,
    };
    const newer = {
      ...older,
      at: "2026-12-10T09:30:00.000Z",
      email: "second@example.com",
      userId: "user-2",
    };
    state.users[0]!.user_metadata = { [OWNER_INBOX_METADATA_KEY]: { alerts: [older, newer] } };

    const inbox = await readOwnerInbox("owner-1");
    expect(inbox.available).toBe(true);
    expect(inbox.alerts.map((alert) => alert.email)).toEqual([
      "second@example.com",
      "first@example.com",
    ]);

    const cleared = await acknowledgeOwnerAlerts("owner-1");
    expect(cleared.cleared).toBe(2);
    const stored = inboxOfCall(0)?.alerts ?? [];
    expect(stored.every((alert) => typeof alert["readAt"] === "string")).toBe(true);
  });

  it("says the inbox is unavailable instead of showing an empty inbox", async () => {
    state.getUserById.mockRejectedValue(new Error("offline"));
    const inbox = await readOwnerInbox("owner-1");
    expect(inbox).toEqual({ alerts: [], available: false });
  });
});
